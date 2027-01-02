import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { runInNewTransaction } from "../database/helpers";
import { PrismaService } from "../database/prisma.service";
import { invoicePdfLockKey } from "./invoice-pdf";

@Injectable()
export class RestoreInvoiceHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle({
    id,
    isTest,
    actorUserId,
  }: {
    id: string;
    isTest: boolean;
    actorUserId: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, isTest, deletedAt: { not: null } },
        select: {
          deletedAt: true,
          version: true,
          pdfHash: true,
          vetClinicId: true,
          organizationId: true,
        },
      });
      if (!invoice?.deletedAt)
        throw new NotFoundException("Deleted invoice not found");

      const { deletedAt, version, pdfHash, vetClinicId, organizationId } =
        invoice;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${invoicePdfLockKey(isTest, pdfHash)}, 0))`;
      const active = { isTest, deletedAt: null };
      const duplicate = await tx.invoice.findFirst({
        where: { ...active, pdfHash, id: { not: id } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException(
          "This PDF has already been imported again. Delete the active copy before restoring this invoice.",
        );
      }

      const restored = await tx.invoice.updateMany({
        where: { id, isTest, deletedAt, version },
        data: { deletedAt: null, version: { increment: 1 } },
      });
      if (!restored.count)
        throw new ConflictException(
          "This invoice has changed. Refresh the invoice list before restoring it.",
        );

      const clinic = await tx.vetClinic.updateMany({
        where: { ...active, id: vetClinicId },
        data: { version: { increment: 1 } },
      });
      if (!clinic.count)
        throw new ConflictException(
          "Restore the invoice's vet clinic before restoring the invoice.",
        );
      const organization = await tx.organization.updateMany({
        where: { ...active, id: organizationId },
        data: { version: { increment: 1 } },
      });
      if (!organization.count)
        throw new ConflictException(
          "Restore the invoice's organization before restoring the invoice.",
        );

      const positions = await tx.catTransaction.updateManyAndReturn({
        where: { invoiceId: id, deletedAt },
        data: { deletedAt: null, version: { increment: 1 } },
        select: { id: true, catId: true },
      });
      const catIds = [...new Set(positions.map((position) => position.catId))];
      const cats = await tx.cat.updateMany({
        where: { ...active, id: { in: catIds } },
        data: { concurrencyToken: randomUUID(), version: { increment: 1 } },
      });
      if (cats.count !== catIds.length)
        throw new ConflictException(
          "One or more cats on this invoice are no longer available.",
        );

      const event = { actorUserId, isTest, invoiceId: id };
      await tx.auditEvent.createMany({
        data: [
          {
            ...event,
            vetClinicId,
            organizationId,
            eventType: "invoice_restored",
          },
          ...positions.map((position) => ({
            ...event,
            catId: position.catId,
            catTransactionId: position.id,
            eventType: "cat_transaction_restored",
          })),
        ],
      });
      return { id };
    });
  }
}

import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { CatPhotoUrlService } from "../cats/cat-photo-url.service";
import { runInNewTransaction } from "../database/helpers";
import { PrismaService } from "../database/prisma.service";
import { InvoiceLine } from "./import-invoice.dto";
import {
  INVOICE_PDF_PREFIX,
  invoicePdfLockKey,
  validateInvoicePdf,
} from "./invoice-pdf";

@Injectable()
export class ImportInvoiceHandler {
  private readonly logger = new Logger(ImportInvoiceHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: CatPhotoUrlService,
  ) {}

  async handle(command: {
    pdf: Buffer;
    fileName: string;
    vetClinicId: string;
    organizationId: string;
    positions: InvoiceLine[];
    actorUserId: string;
    isTest: boolean;
  }) {
    const {
      vetClinicId,
      organizationId,
      fileName,
      positions,
      actorUserId,
      isTest,
    } = command;
    await validateInvoicePdf({ buffer: command.pdf });
    const pdfHash = createHash("sha256").update(command.pdf).digest("hex");
    const hashKey = { isTest, pdfHash };
    const where = { ...hashKey, deletedAt: null };
    const duplicate = "This PDF has already been imported";
    if (await this.prisma.invoice.findFirst({ where, select: { id: true } })) {
      throw new ConflictException(duplicate);
    }

    const pdfKey = `${INVOICE_PDF_PREFIX}${randomUUID()}.pdf`;
    try {
      await this.storage.uploadPdf(pdfKey, command.pdf);
      return await runInNewTransaction(this.prisma, async (tx) => {
        // Serialize imports of the same PDF, including across application instances.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${invoicePdfLockKey(isTest, pdfHash)}, 0))`;
        if (await tx.invoice.findFirst({ where, select: { id: true } })) {
          throw new ConflictException(duplicate);
        }
        const active = { isTest, deletedAt: null };
        const creator = await tx.user.updateMany({
          where: { ...active, id: actorUserId, status: "ACTIVE" },
          data: { version: { increment: 1 } },
        });
        if (creator.count !== 1)
          throw new NotFoundException("Invoice importer not found");
        const clinic = await tx.vetClinic.updateMany({
          where: { ...active, id: vetClinicId },
          data: { version: { increment: 1 } },
        });
        if (clinic.count !== 1)
          throw new NotFoundException("Vet clinic not found");
        const organization = await tx.organization.updateMany({
          where: { ...active, id: organizationId },
          data: { version: { increment: 1 } },
        });
        if (organization.count !== 1)
          throw new NotFoundException("Organization not found");
        const catIds = [...new Set(positions.map((line) => line.catId))];
        const cats = await tx.cat.updateMany({
          where: { ...active, id: { in: catIds } },
          data: { concurrencyToken: randomUUID(), version: { increment: 1 } },
        });
        if (cats.count !== catIds.length) {
          throw new NotFoundException(
            "One or more selected cats are no longer available",
          );
        }

        const invoice = await tx.invoice.create({
          data: {
            ...hashKey,
            vetClinicId,
            organizationId,
            fileName,
            pdfKey,
            catTransactions: {
              createMany: {
                data: positions.map((position) => ({
                  ...position,
                  organizationId,
                  vetClinicId,
                  createdById: actorUserId,
                })),
              },
            },
          },
          select: {
            id: true,
            catTransactions: { select: { id: true, catId: true } },
          },
        });
        await tx.auditEvent.createMany({
          data: [
            {
              actorUserId,
              isTest,
              invoiceId: invoice.id,
              vetClinicId,
              organizationId,
              eventType: "invoice_created",
            },
            ...invoice.catTransactions.map(({ id, catId }) => ({
              actorUserId,
              isTest,
              catId,
              catTransactionId: id,
              invoiceId: invoice.id,
              eventType: "cat_transaction_created",
            })),
          ],
        });
        return { id: invoice.id };
      });
    } catch (error) {
      try {
        // A dropped connection during commit can leave a successfully saved invoice.
        const saved = await this.prisma.invoice.findUnique({
          where: { pdfKey },
          select: { id: true },
        });
        if (!saved) await this.storage.deleteDocument(pdfKey);
      } catch {
        this.logger.warn(`Could not clean up invoice PDF ${pdfKey}`);
      }
      throw error;
    }
  }
}

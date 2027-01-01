import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { runInNewTransaction } from "../database/helpers";
import { PrismaService } from "../database/prisma.service";
import type { InvoiceLine } from "./import-invoice.dto";

function catName(cat: { name: string; nameNumber: number }) {
  return cat.nameNumber > 1 ? `${cat.name} #${cat.nameNumber}` : cat.name;
}

@Injectable()
export class UpdateInvoiceHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle(command: {
    id: string;
    version: number;
    organizationId: string;
    vetClinicId: string;
    positions: Array<InvoiceLine & { id: string }>;
    actorUserId: string;
    isTest: boolean;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const {
        id,
        isTest,
        actorUserId,
        positions,
        vetClinicId,
        organizationId,
      } = command;
      const active = { isTest, deletedAt: null };
      const locked = await tx.invoice.updateMany({
        where: { ...active, id, version: command.version },
        data: { version: { increment: 1 } },
      });
      if (!locked.count) {
        const invoice = await tx.invoice.findFirst({
          where: { ...active, id },
          select: { id: true },
        });
        if (!invoice) throw new NotFoundException("Invoice not found");
        throw new ConflictException(
          "This invoice has changed. Close the editor and reopen it before saving.",
        );
      }

      const invoice = await tx.invoice.findUniqueOrThrow({
        where: { id },
        include: {
          vetClinic: { select: { id: true, name: true } },
          organization: { select: { id: true, name: true } },
          catTransactions: {
            where: { deletedAt: null },
            include: { cat: { select: { name: true, nameNumber: true } } },
          },
        },
      });
      const edits = new Map(
        positions.map((position) => [position.id, position]),
      );
      if (
        edits.size !== positions.length ||
        edits.size !== invoice.catTransactions.length ||
        invoice.catTransactions.some((position) => !edits.has(position.id))
      ) {
        throw new BadRequestException(
          "Each existing invoice position must be included exactly once",
        );
      }

      const event = { invoiceId: id, isTest, actorUserId };
      const audit: Prisma.AuditEventCreateManyInput[] = [];
      const directoryChanges: Array<{
        field: string;
        oldValue: string;
        newValue: string;
      }> = [];
      if (vetClinicId !== invoice.vetClinicId) {
        const [clinic] = await tx.vetClinic.updateManyAndReturn({
          where: { ...active, id: vetClinicId },
          data: { version: { increment: 1 } },
          select: { name: true },
        });
        if (!clinic) throw new NotFoundException("Vet clinic not found");
        const change = {
          oldValue: invoice.vetClinic.name,
          newValue: clinic.name,
        };
        directoryChanges.push({ field: "vet_clinic", ...change });
        audit.push({
          ...event,
          ...change,
          vetClinicId,
          eventType: "invoice_vet_clinic_changed",
        });
      }
      if (organizationId !== invoice.organizationId) {
        const [organization] = await tx.organization.updateManyAndReturn({
          where: { ...active, id: organizationId },
          data: { version: { increment: 1 } },
          select: { name: true },
        });
        if (!organization)
          throw new NotFoundException("Organization not found");
        const change = {
          oldValue: invoice.organization.name,
          newValue: organization.name,
        };
        directoryChanges.push({ field: "organization", ...change });
        audit.push({
          ...event,
          ...change,
          organizationId,
          eventType: "invoice_organization_changed",
        });
      }

      const reassignedCats = [
        ...new Set(
          invoice.catTransactions.flatMap((previous) => {
            const { catId } = edits.get(previous.id)!;
            return catId === previous.catId ? [] : [catId];
          }),
        ),
      ];
      const cats = await tx.cat.updateManyAndReturn({
        where: { ...active, id: { in: reassignedCats } },
        data: { concurrencyToken: randomUUID(), version: { increment: 1 } },
        select: { id: true, name: true, nameNumber: true },
      });
      if (cats.length !== reassignedCats.length) {
        throw new NotFoundException(
          "One or more selected cats are no longer available",
        );
      }
      const newCatNames = new Map(cats.map((cat) => [cat.id, catName(cat)]));

      const updates = invoice.catTransactions.flatMap((previous) => {
        const line = edits.get(previous.id)!;
        const lineEvent = {
          ...event,
          catTransactionId: previous.id,
          catId: line.catId,
        };
        const changes = [...directoryChanges];
        if (previous.catId !== line.catId) {
          const change = {
            field: "cat",
            oldValue: catName(previous.cat),
            newValue: newCatNames.get(line.catId)!,
          };
          changes.push(change);
          audit.push({
            ...lineEvent,
            catId: previous.catId,
            eventType: "cat_transaction_cat_changed",
            oldValue: change.oldValue,
            newValue: change.newValue,
          });
        }
        if (line.description !== previous.description) {
          changes.push({
            field: "description",
            oldValue: previous.description,
            newValue: line.description,
          });
        }
        for (const [field, eventField] of [
          ["quantity", "quantity"],
          ["unitPrice", "unit_price"],
          ["total", "total"],
        ] as const) {
          const value = new Prisma.Decimal(line[field]);
          if (!previous[field].equals(value)) {
            changes.push({
              field: eventField,
              oldValue: previous[field].toString(),
              newValue: value.toString(),
            });
          }
        }
        if (!changes.length) return [];
        audit.push(
          ...changes.map(({ field, oldValue, newValue }) => ({
            ...lineEvent,
            eventType: `cat_transaction_${field}_changed`,
            oldValue,
            newValue,
          })),
        );
        const { id: positionId, ...values } = line;
        return [
          {
            where: { id: positionId },
            data: {
              ...values,
              organizationId,
              vetClinicId,
              version: { increment: 1 },
            },
          },
        ];
      });

      if (audit.length) {
        await tx.invoice.update({
          where: { id },
          data: {
            organizationId,
            vetClinicId,
            catTransactions: { update: updates },
          },
        });
        await tx.auditEvent.createMany({ data: audit });
      }
      return { id };
    });
  }
}

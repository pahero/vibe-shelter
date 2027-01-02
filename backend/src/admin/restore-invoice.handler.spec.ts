import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import { runInTestTransaction } from "../test-utils/test-db";
import { RestoreInvoiceHandler } from "./restore-invoice.handler";

describe("RestoreInvoiceHandler", () => {
  it("restores only positions from the invoice deletion and emits value-free audit events", async () => {
    await runInTestTransaction(async (tx) => {
      const { invoice, clinic, organization, cat, user, position, command } =
        await createInvoiceFixture(tx);
      const deletedAt = new Date();
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { deletedAt, version: 1 },
      });
      await tx.catTransaction.update({
        where: { id: position.id },
        data: { deletedAt, version: 1 },
      });
      const earlier = await tx.catTransaction.create({
        data: {
          ...position,
          id: crypto.randomUUID(),
          invoiceId: invoice.id,
          vetClinicId: clinic.id,
          organizationId: organization.id,
          createdById: user.id,
          deletedAt: new Date(deletedAt.getTime() - 60_000),
        },
      });
      await expect(
        new RestoreInvoiceHandler(tx as PrismaService).handle(command),
      ).resolves.toEqual({ id: invoice.id });
      await expect(
        tx.invoice.findUniqueOrThrow({ where: { id: invoice.id } }),
      ).resolves.toMatchObject({
        deletedAt: null,
        version: 2,
        pdfKey: invoice.pdfKey,
      });
      await expect(
        tx.catTransaction.findUniqueOrThrow({ where: { id: position.id } }),
      ).resolves.toMatchObject({ deletedAt: null, version: 2 });
      await expect(
        tx.catTransaction.findUniqueOrThrow({ where: { id: earlier.id } }),
      ).resolves.toMatchObject({
        deletedAt: earlier.deletedAt,
        version: earlier.version,
      });
      expect(
        (await tx.cat.findUniqueOrThrow({ where: { id: cat.id } }))
          .concurrencyToken,
      ).not.toBe(cat.concurrencyToken);
      expect(
        (await tx.vetClinic.findUniqueOrThrow({ where: { id: clinic.id } }))
          .version,
      ).toBe(1);
      expect(
        (
          await tx.organization.findUniqueOrThrow({
            where: { id: organization.id },
          })
        ).version,
      ).toBe(1);
      const audit = await tx.auditEvent.findMany({
        where: { invoiceId: invoice.id },
      });
      expect(audit).toHaveLength(2);
      expect(audit).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: "invoice_restored",
            vetClinicId: clinic.id,
            organizationId: organization.id,
            actorUserId: user.id,
            oldValue: null,
            newValue: null,
          }),
          expect.objectContaining({
            eventType: "cat_transaction_restored",
            catTransactionId: position.id,
            catId: cat.id,
            actorUserId: user.id,
            oldValue: null,
            newValue: null,
          }),
        ]),
      );
    });
  });

  it("rejects an active invoice", async () => {
    await runInTestTransaction(async (tx) => {
      const { command } = await createInvoiceFixture(tx);
      await expect(
        new RestoreInvoiceHandler(tx as PrismaService).handle(command),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it.each([
    ["duplicate", "already been imported again"],
    ["clinic", "Restore the invoice's vet clinic"],
    ["organization", "Restore the invoice's organization"],
    ["cat", "cats on this invoice are no longer available"],
  ] as const)(
    "rejects an unavailable %s during restoration",
    async (reason, message) => {
      await runInTestTransaction(async (tx) => {
        const { invoice, clinic, organization, cat, position, command } =
          await createInvoiceFixture(tx);
        const deletedAt = new Date();
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { deletedAt },
        });
        await tx.catTransaction.update({
          where: { id: position.id },
          data: { deletedAt },
        });
        switch (reason) {
          case "duplicate":
            await tx.invoice.create({
              data: {
                pdfHash: invoice.pdfHash,
                pdfKey: crypto.randomUUID(),
                fileName: invoice.fileName,
                vetClinicId: clinic.id,
                organizationId: organization.id,
              },
            });
            break;
          case "clinic":
            await tx.vetClinic.update({
              where: { id: clinic.id },
              data: { deletedAt },
            });
            break;
          case "organization":
            await tx.organization.update({
              where: { id: organization.id },
              data: { deletedAt },
            });
            break;
          case "cat":
            await tx.cat.update({ where: { id: cat.id }, data: { deletedAt } });
            break;
        }
        await expect(
          new RestoreInvoiceHandler(tx as PrismaService).handle(command),
        ).rejects.toThrow(message);
        expect(
          await tx.auditEvent.count({ where: { invoiceId: invoice.id } }),
        ).toBe(0);
      });
    },
  );
});

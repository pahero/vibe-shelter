import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import { runInTestTransaction } from "../test-utils/test-db";
import { DeleteInvoiceHandler } from "./delete-invoice.handler";

describe("DeleteInvoiceHandler", () => {
  it("deletes active linked transactions, retains the original PDF reference and audits the deletion", async () => {
    await runInTestTransaction(async (tx) => {
      const { command, position, invoice, user, cat, organization, clinic } =
        await createInvoiceFixture(tx);
      const standalone = await tx.catTransaction.create({
        data: {
          ...position,
          id: crypto.randomUUID(),
          createdById: user.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
        },
      });
      await new DeleteInvoiceHandler(tx as PrismaService).handle(command);
      const record = await tx.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      expect(record).toMatchObject({
        deletedAt: expect.any(Date),
        version: 1,
        pdfKey: invoice.pdfKey,
      });
      expect(
        await tx.catTransaction.findUnique({ where: { id: position.id } }),
      ).toMatchObject({ deletedAt: record.deletedAt, version: 1 });
      expect(
        await tx.catTransaction.findUnique({ where: { id: standalone.id } }),
      ).toMatchObject({ deletedAt: null, version: 0 });
      expect(
        await tx.auditEvent.findMany({ where: { invoiceId: invoice.id } }),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: "invoice_deleted",
            oldValue: null,
            newValue: null,
            actorUserId: user.id,
          }),
          expect.objectContaining({
            eventType: "cat_transaction_deleted",
            oldValue: null,
            newValue: null,
            catId: cat.id,
            catTransactionId: position.id,
          }),
        ]),
      );
    });
  });

  it("rejects a missing invoice", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteInvoiceHandler(tx as PrismaService).handle({
          id: "missing",
          isTest: false,
          actorUserId: "admin",
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

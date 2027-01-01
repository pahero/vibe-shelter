import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import { runInTestTransaction } from "../test-utils/test-db";
import { GetInvoiceHandler } from "./get-invoice.handler";

describe("GetInvoiceHandler", () => {
  it("returns active positions with decimal strings and the invoice version", async () => {
    await runInTestTransaction(async (tx) => {
      const { invoice, clinic, organization, cat, position } =
        await createInvoiceFixture(tx);
      await tx.catTransaction.create({
        data: {
          ...position,
          id: crypto.randomUUID(),
          deletedAt: new Date(),
          invoiceId: invoice.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: invoice.catTransactions[0].createdById,
        },
      });
      await expect(
        new GetInvoiceHandler(tx as PrismaService).handle({
          id: invoice.id,
          isTest: false,
        }),
      ).resolves.toEqual({
        id: invoice.id,
        version: 0,
        fileName: invoice.fileName,
        vetClinic: { id: clinic.id, name: clinic.name },
        organization: { id: organization.id, name: organization.name },
        positions: [
          {
            ...position,
            unitPrice: "12.3",
            total: "12.3",
            cat: { id: cat.id, name: cat.name, nameNumber: 1 },
          },
        ],
      });
    });
  });

  it("rejects a deleted invoice", async () => {
    await runInTestTransaction(async (tx) => {
      const { invoice } = await createInvoiceFixture(tx);
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await expect(
        new GetInvoiceHandler(tx as PrismaService).handle({
          id: invoice.id,
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

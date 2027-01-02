import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createInvoiceFixture } from "../../test-utils/invoice-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { ListCatTransactionsHandler } from "./list-cat-transactions.handler";

describe("ListCatTransactionsHandler", () => {
  it("paginates active transactions while summing every page by organization exactly", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, clinic, organization, user, invoice, position } =
        await createInvoiceFixture(tx);
      const second = await tx.organization.create({
        data: {
          name: "Other organization",
          responsibleUserId: user.id,
          deletedAt: new Date(),
        },
      });
      await tx.catTransaction.update({
        where: { id: position.id },
        data: { createdAt: new Date("2026-01-01"), total: "0.10" },
      });
      await tx.catTransaction.createMany({
        data: [
          {
            catId: cat.id,
            organizationId: organization.id,
            vetClinicId: clinic.id,
            createdById: user.id,
            description: "Credit",
            quantity: 1,
            unitPrice: "-0.03",
            total: "-0.03",
            createdAt: new Date("2026-01-02"),
          },
          {
            catId: cat.id,
            organizationId: second.id,
            vetClinicId: clinic.id,
            createdById: user.id,
            description: "Treatment",
            quantity: "1.25",
            unitPrice: "12.34",
            total: "15.43",
            createdAt: new Date("2026-01-03"),
          },
          {
            catId: cat.id,
            organizationId: second.id,
            vetClinicId: clinic.id,
            createdById: user.id,
            description: "Deleted",
            quantity: 1,
            unitPrice: 500,
            total: 500,
            deletedAt: new Date(),
            createdAt: new Date("2026-01-04"),
          },
        ],
      });
      const result = await new ListCatTransactionsHandler(
        tx as PrismaService,
      ).handle({ catId: cat.id, isTest: cat.isTest, skip: 1, limit: 1 });
      expect(result).toMatchObject({
        total: 3,
        skip: 1,
        limit: 1,
        balance: "15.50",
        data: [
          {
            description: "Credit",
            quantity: "1.000",
            unitPrice: "-0.03",
            total: "-0.03",
            organizationName: organization.name,
            vetClinicName: clinic.name,
          },
        ],
        organizationBalances: expect.arrayContaining([
          {
            organizationId: organization.id,
            organizationName: organization.name,
            balance: "0.07",
          },
          {
            organizationId: second.id,
            organizationName: second.name,
            balance: "15.43",
          },
        ]),
      });
      expect(result.data).toHaveLength(1);
      expect(result.organizationBalances).toHaveLength(2);
      expect(invoice.id).toBeTruthy();
    });
  });

  it("returns zero and empty lists when the cat has no active transactions", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, position } = await createInvoiceFixture(tx);
      await tx.catTransaction.update({
        where: { id: position.id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await expect(
        new ListCatTransactionsHandler(tx as PrismaService).handle({
          catId: cat.id,
          isTest: cat.isTest,
          skip: 0,
          limit: 20,
        }),
      ).resolves.toEqual({
        data: [],
        total: 0,
        balance: "0",
        organizationBalances: [],
        skip: 0,
        limit: 20,
      });
    });
  });

  it.each(["wrong partition", "deleted"] as const)(
    "rejects a cat that is %s",
    async (reason) => {
      await runInTestTransaction(async (tx) => {
        const { cat } = await createInvoiceFixture(tx);
        if (reason === "deleted") {
          await tx.cat.update({
            where: { id: cat.id },
            data: {
              deletedAt: new Date(),
              concurrencyToken: crypto.randomUUID(),
            },
          });
        }
        await expect(
          new ListCatTransactionsHandler(tx as PrismaService).handle({
            catId: cat.id,
            isTest: reason === "wrong partition" ? !cat.isTest : cat.isTest,
            skip: 0,
            limit: 20,
          }),
        ).rejects.toThrow(NotFoundException);
      });
    },
  );
});

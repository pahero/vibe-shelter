import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import { runInTestTransaction } from "../test-utils/test-db";
import { ListInvoicesHandler } from "./list-invoices.handler";

describe("ListInvoicesHandler", () => {
  it.each([false, true])(
    "lists invoices within the partition (includeDeleted=%s)",
    async (includeDeleted) => {
      await runInTestTransaction(async (tx) => {
        const { invoice, clinic, organization } =
          await createInvoiceFixture(tx);
        const archived = await tx.invoice.create({
          data: {
            vetClinicId: clinic.id,
            organizationId: organization.id,
            pdfHash: crypto.randomUUID(),
            pdfKey: crypto.randomUUID(),
            fileName: "deleted.pdf",
            deletedAt: new Date(),
          },
        });
        const otherPartition = await tx.invoice.create({
          data: {
            vetClinicId: clinic.id,
            organizationId: organization.id,
            pdfHash: crypto.randomUUID(),
            pdfKey: crypto.randomUUID(),
            fileName: "test.pdf",
            isTest: true,
          },
        });
        const result = await new ListInvoicesHandler(
          tx as PrismaService,
        ).handle({ isTest: false, includeDeleted });
        expect(result.invoices).toContainEqual(
          expect.objectContaining({ id: invoice.id, deleted: false }),
        );
        expect(
          result.invoices.find(({ id }) => id === archived.id)?.deleted,
        ).toBe(includeDeleted ? true : undefined);
        expect(result.invoices.some(({ id }) => id === otherPartition.id)).toBe(
          false,
        );
      });
    },
  );
});

import { runInTestTransaction } from "../test-utils/test-db";

describe("invoice storage", () => {
  it("stores cat transactions with exact decimal values, with or without an invoice", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      const organization = await tx.organization.create({
        data: { name: "Organization", responsibleUserId: user.id },
      });
      const cat = await tx.cat.create({
        data: {
          name: `Transaction ${crypto.randomUUID()}`,
          currentLocation: { create: { name: "Location" } },
        },
      });
      const hash = crypto.randomUUID();
      const invoice = await tx.invoice.create({
        data: {
          vetClinicId: clinic.id,
          organizationId: organization.id,
          pdfHash: hash,
          pdfKey: crypto.randomUUID(),
          fileName: "invoice.pdf",
          catTransactions: {
            create: {
              catId: cat.id,
              organizationId: organization.id,
              vetClinicId: clinic.id,
              createdById: user.id,
              description: "Treatment",
              quantity: "1.250",
              unitPrice: "12.34",
              total: "15.43",
            },
          },
        },
        include: { catTransactions: true },
      });
      await tx.invoice.create({
        data: {
          vetClinicId: clinic.id,
          organizationId: organization.id,
          pdfHash: hash,
          pdfKey: crypto.randomUUID(),
          fileName: "test-invoice.pdf",
          isTest: true,
        },
      });

      const { id: standaloneId } = await tx.catTransaction.create({
        data: {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: user.id,
          description: "Standalone transaction",
          quantity: "1",
          unitPrice: "5",
          total: "5",
        },
      });
      await expect(
        tx.catTransaction.findUnique({ where: { id: standaloneId } }),
      ).resolves.toMatchObject({
        invoiceId: null,
        catId: cat.id,
        organizationId: organization.id,
        vetClinicId: clinic.id,
        createdById: user.id,
      });

      expect(invoice.catTransactions).toHaveLength(1);
      const [transaction] = invoice.catTransactions;
      expect(transaction.catId).toBe(cat.id);
      expect(transaction.quantity.toString()).toBe("1.25");
      expect(transaction.unitPrice.toString()).toBe("12.34");
      expect(transaction.total.toString()).toBe("15.43");
      expect(await tx.invoice.count({ where: { pdfHash: hash } })).toBe(2);
    });
  });
});

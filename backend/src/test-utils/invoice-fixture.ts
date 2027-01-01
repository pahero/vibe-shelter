import { Prisma } from "@prisma/client";

export async function createInvoiceFixture(tx: Prisma.TransactionClient) {
  const user = await tx.user.create({
    data: { email: `${crypto.randomUUID()}@example.com`, fullName: "Admin" },
  });
  const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
  const organization = await tx.organization.create({
    data: { name: "Organization", responsibleUserId: user.id },
  });
  const cat = await tx.cat.create({
    data: {
      name: crypto.randomUUID(),
      currentLocation: { create: { name: "Location" } },
    },
  });
  const line = {
    catId: cat.id,
    description: "Consultation",
    quantity: "1",
    unitPrice: "12.30",
    total: "12.30",
  };
  const invoice = await tx.invoice.create({
    data: {
      vetClinicId: clinic.id,
      organizationId: organization.id,
      pdfHash: crypto.randomUUID(),
      pdfKey: crypto.randomUUID(),
      fileName: "invoice.pdf",
      catTransactions: {
        create: {
          ...line,
          vetClinicId: clinic.id,
          organizationId: organization.id,
          createdById: user.id,
        },
      },
    },
    include: { catTransactions: true },
  });
  const position = { id: invoice.catTransactions[0].id, ...line };
  return {
    invoice,
    cat,
    clinic,
    organization,
    user,
    position,
    command: {
      id: invoice.id,
      isTest: false,
      actorUserId: user.id,
      version: 0,
      vetClinicId: clinic.id,
      organizationId: organization.id,
      positions: [position],
    },
  };
}

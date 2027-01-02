import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import { runInTestTransaction } from "../test-utils/test-db";
import { UpdateInvoiceHandler } from "./update-invoice.handler";

describe("UpdateInvoiceHandler", () => {
  it("updates every changed field and audits both cats when reassigning a transaction", async () => {
    await runInTestTransaction(async (tx) => {
      const { command, invoice, position, user, cat } =
        await createInvoiceFixture(tx);
      const clinic = await tx.vetClinic.create({
        data: { name: "Correct clinic" },
      });
      const organization = await tx.organization.create({
        data: { name: "Correct organization", responsibleUserId: user.id },
      });
      const newCat = await tx.cat.create({
        data: {
          name: crypto.randomUUID(),
          nameNumber: 2,
          currentLocationId: cat.currentLocationId,
        },
      });
      await expect(
        new UpdateInvoiceHandler(tx as PrismaService).handle({
          ...command,
          vetClinicId: clinic.id,
          organizationId: organization.id,
          positions: [
            {
              ...position,
              catId: newCat.id,
              description: "Follow-up",
              quantity: "2.5",
              unitPrice: "5",
              total: "12.50",
            },
          ],
        }),
      ).resolves.toEqual({ id: invoice.id });
      const record = await tx.catTransaction.findUniqueOrThrow({
        where: { id: position.id },
      });
      expect(record).toMatchObject({
        version: 1,
        catId: newCat.id,
        vetClinicId: clinic.id,
        organizationId: organization.id,
        invoiceId: invoice.id,
        createdById: user.id,
        description: "Follow-up",
      });
      expect(
        [record.quantity, record.unitPrice, record.total].map(String),
      ).toEqual(["2.5", "5", "12.5"]);
      const saved = await tx.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      expect(saved).toMatchObject({
        version: 1,
        vetClinicId: clinic.id,
        organizationId: organization.id,
        pdfKey: invoice.pdfKey,
      });
      expect(
        (await tx.cat.findUniqueOrThrow({ where: { id: newCat.id } }))
          .concurrencyToken,
      ).not.toBe(newCat.concurrencyToken);
      const audit = await tx.auditEvent.findMany({
        where: { invoiceId: invoice.id, actorUserId: user.id },
        select: {
          eventType: true,
          catId: true,
          oldValue: true,
          newValue: true,
        },
      });
      expect(audit).toHaveLength(10);
      expect(audit).toEqual(
        expect.arrayContaining([
          {
            eventType: "invoice_vet_clinic_changed",
            catId: null,
            oldValue: "Clinic",
            newValue: clinic.name,
          },
          {
            eventType: "invoice_organization_changed",
            catId: null,
            oldValue: "Organization",
            newValue: organization.name,
          },
          {
            eventType: "cat_transaction_vet_clinic_changed",
            catId: newCat.id,
            oldValue: "Clinic",
            newValue: clinic.name,
          },
          {
            eventType: "cat_transaction_organization_changed",
            catId: newCat.id,
            oldValue: "Organization",
            newValue: organization.name,
          },
          {
            eventType: "cat_transaction_cat_changed",
            catId: cat.id,
            oldValue: cat.name,
            newValue: `${newCat.name} #2`,
          },
          {
            eventType: "cat_transaction_cat_changed",
            catId: newCat.id,
            oldValue: cat.name,
            newValue: `${newCat.name} #2`,
          },
          {
            eventType: "cat_transaction_description_changed",
            catId: newCat.id,
            oldValue: "Consultation",
            newValue: "Follow-up",
          },
          {
            eventType: "cat_transaction_quantity_changed",
            catId: newCat.id,
            oldValue: "1",
            newValue: "2.5",
          },
          {
            eventType: "cat_transaction_unit_price_changed",
            catId: newCat.id,
            oldValue: "12.3",
            newValue: "5",
          },
          {
            eventType: "cat_transaction_total_changed",
            catId: newCat.id,
            oldValue: "12.3",
            newValue: "12.5",
          },
        ]),
      );
    });
  });

  it("does not write field audits for an unchanged form, even with archived references", async () => {
    await runInTestTransaction(async (tx) => {
      const { command, invoice, clinic, organization, cat, position } =
        await createInvoiceFixture(tx);
      const deletedAt = new Date();
      await tx.vetClinic.update({
        where: { id: clinic.id },
        data: { deletedAt },
      });
      await tx.organization.update({
        where: { id: organization.id },
        data: { deletedAt },
      });
      await tx.cat.update({ where: { id: cat.id }, data: { deletedAt } });
      await expect(
        new UpdateInvoiceHandler(tx as PrismaService).handle(command),
      ).resolves.toEqual({ id: invoice.id });
      expect(
        await tx.auditEvent.count({ where: { invoiceId: invoice.id } }),
      ).toBe(0);
      expect(
        (
          await tx.catTransaction.findUniqueOrThrow({
            where: { id: position.id },
          })
        ).version,
      ).toBe(0);
    });
  });

  it("rejects a stale version", async () => {
    await runInTestTransaction(async (tx) => {
      const { command } = await createInvoiceFixture(tx);
      await expect(
        new UpdateInvoiceHandler(tx as PrismaService).handle({
          ...command,
          version: 1,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  it("rejects invoices from a different partition", async () => {
    await runInTestTransaction(async (tx) => {
      const { command } = await createInvoiceFixture(tx);
      await expect(
        new UpdateInvoiceHandler(tx as PrismaService).handle({
          ...command,
          isTest: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it.each([
    ["omit", BadRequestException],
    ["duplicate", BadRequestException],
    ["foreign position", BadRequestException],
    ["clinic", "Vet clinic not found"],
    ["organization", "Organization not found"],
    ["cat", "selected cats are no longer available"],
  ] as const)("rejects an invalid %s change", async (kind, error) => {
    await runInTestTransaction(async (tx) => {
      const { command, position } = await createInvoiceFixture(tx);
      const unavailable = crypto.randomUUID();
      const changes = {
        omit: { positions: [] },
        duplicate: { positions: [position, position] },
        "foreign position": { positions: [{ ...position, id: unavailable }] },
        clinic: { vetClinicId: unavailable },
        organization: { organizationId: unavailable },
        cat: { positions: [{ ...position, catId: unavailable }] },
      }[kind];
      await expect(
        new UpdateInvoiceHandler(tx as PrismaService).handle({
          ...command,
          ...changes,
        }),
      ).rejects.toThrow(error);
    });
  });
});

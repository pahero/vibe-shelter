import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { createHash, randomUUID } from "node:crypto";
import { CatPhotoUrlService } from "../cats/cat-photo-url.service";
import { PrismaService } from "../database/prisma.service";
import {
  createBucket,
  deleteBucket,
  getS3Client,
  runInTestTransaction,
} from "../test-utils/test-db";
import { ImportInvoiceHandler } from "./import-invoice.handler";

async function fixtures(tx: Prisma.TransactionClient) {
  const user = await tx.user.create({
    data: { email: `${randomUUID()}@example.com`, fullName: "Importer" },
  });
  const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
  const organization = await tx.organization.create({
    data: { name: "Organization", responsibleUserId: user.id },
  });
  const cat = await tx.cat.create({
    data: {
      name: randomUUID(),
      currentLocation: { create: { name: "Location" } },
    },
  });
  const document = await PDFDocument.create();
  document.addPage();
  return {
    pdf: Buffer.from(await document.save()),
    fileName: "bill.pdf",
    vetClinicId: clinic.id,
    organizationId: organization.id,
    actorUserId: user.id,
    isTest: false,
    positions: [
      {
        catId: cat.id,
        description: "Consultation",
        quantity: "1",
        unitPrice: "12.50",
        total: "12.50",
      },
    ],
  };
}

describe("ImportInvoiceHandler", () => {
  const s3 = getS3Client();
  let bucket: string;
  let storage: CatPhotoUrlService;

  beforeEach(async () => {
    bucket = await createBucket("invoice-unit", s3);
    storage = new CatPhotoUrlService(
      new ConfigService({ s3: { bucketName: bucket } }),
      s3,
    );
  });

  afterEach(async () => {
    await deleteBucket(bucket, s3);
  });

  afterAll(() => s3.destroy());

  it("writes the exact PDF, hash and reviewed amounts", async () => {
    await runInTestTransaction(async (tx) => {
      const command = await fixtures(tx);
      const result = await new ImportInvoiceHandler(
        tx as PrismaService,
        storage,
      ).handle(command);
      const saved = await tx.invoice.findUniqueOrThrow({
        where: result,
        include: { catTransactions: true },
      });
      expect(saved).toMatchObject({
        fileName: command.fileName,
        vetClinicId: command.vetClinicId,
        organizationId: command.organizationId,
        currency: "EUR",
        isTest: command.isTest,
        pdfHash: createHash("sha256").update(command.pdf).digest("hex"),
      });
      expect(await storage.downloadPdf(saved.pdfKey)).toEqual(
        new Uint8Array(command.pdf),
      );
      const [transaction] = saved.catTransactions;
      expect(transaction).toMatchObject({
        description: "Consultation",
        catId: command.positions[0].catId,
        invoiceId: saved.id,
        organizationId: command.organizationId,
        vetClinicId: command.vetClinicId,
        createdById: command.actorUserId,
      });
      expect(transaction.quantity.toString()).toBe("1");
      expect(transaction.unitPrice.toString()).toBe("12.5");
      expect(transaction.total.toString()).toBe("12.5");
      expect(
        (
          await tx.user.findUniqueOrThrow({
            where: { id: command.actorUserId },
          })
        ).version,
      ).toBe(1);
      expect(
        await tx.auditEvent.count({
          where: {
            actorUserId: command.actorUserId,
            invoiceId: result.id,
            oldValue: null,
            newValue: null,
          },
        }),
      ).toBe(2);
    });
  });

  it("rejects an invalid PDF without storing it", async () => {
    await runInTestTransaction(async (tx) => {
      const command = await fixtures(tx);
      await expect(
        new ImportInvoiceHandler(tx as PrismaService, storage).handle({
          ...command,
          pdf: Buffer.from("Not a PDF"),
        }),
      ).rejects.toThrow("Please upload a valid PDF file");
      expect(await storage.listPhotoObjects("invoices/")).toEqual([]);
    });
  });

  it("rejects a known hash before storing another copy", async () => {
    await runInTestTransaction(async (tx) => {
      const command = await fixtures(tx);
      await tx.invoice.create({
        data: {
          vetClinicId: command.vetClinicId,
          organizationId: command.organizationId,
          fileName: command.fileName,
          isTest: command.isTest,
          pdfHash: createHash("sha256").update(command.pdf).digest("hex"),
          pdfKey: randomUUID(),
        },
      });
      await expect(
        new ImportInvoiceHandler(tx as PrismaService, storage).handle(command),
      ).rejects.toThrow("already been imported");
      expect(await storage.listPhotoObjects("invoices/")).toEqual([]);
    });
  });

  it.each([
    ["creator", "Invoice importer not found"],
    ["clinic", "Vet clinic not found"],
    ["organization", "Organization not found"],
    ["cat", "selected cats are no longer available"],
  ] as const)(
    "rejects an unavailable %s and removes its PDF",
    async (entity, message) => {
      await runInTestTransaction(async (tx) => {
        const command = await fixtures(tx);
        if (entity === "creator") {
          await tx.user.update({
            where: { id: command.actorUserId },
            data: { status: "INACTIVE" },
          });
        } else if (entity === "clinic") {
          await tx.vetClinic.update({
            where: { id: command.vetClinicId },
            data: { isTest: true },
          });
        } else if (entity === "organization") {
          await tx.organization.update({
            where: { id: command.organizationId },
            data: { deletedAt: new Date() },
          });
        } else {
          await tx.cat.update({
            where: { id: command.positions[0].catId },
            data: { deletedAt: new Date() },
          });
        }
        await expect(
          new ImportInvoiceHandler(tx as PrismaService, storage).handle(
            command,
          ),
        ).rejects.toThrow(message);
        expect(await storage.listPhotoObjects("invoices/")).toEqual([]);
        expect(
          await tx.invoice.count({
            where: { vetClinicId: command.vetClinicId },
          }),
        ).toBe(0);
      });
    },
  );
});

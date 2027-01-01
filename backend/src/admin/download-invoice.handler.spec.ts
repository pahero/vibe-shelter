import { ConfigService } from "@nestjs/config";
import { NotFoundException } from "@nestjs/common";
import { CatPhotoUrlService } from "../cats/cat-photo-url.service";
import { PrismaService } from "../database/prisma.service";
import { createInvoiceFixture } from "../test-utils/invoice-fixture";
import {
  createBucket,
  deleteBucket,
  getS3Client,
  runInTestTransaction,
} from "../test-utils/test-db";
import { DownloadInvoiceHandler } from "./download-invoice.handler";

describe("DownloadInvoiceHandler", () => {
  const s3 = getS3Client();
  let bucket: string;
  let storage: CatPhotoUrlService;

  beforeEach(async () => {
    bucket = await createBucket("invoice-pdf", s3);
    storage = new CatPhotoUrlService(
      new ConfigService({ s3: { bucketName: bucket } }),
      s3,
    );
  });

  afterEach(async () => {
    await deleteBucket(bucket, s3);
  });

  afterAll(() => s3.destroy());

  it("returns the stored bytes and original filename", async () => {
    await runInTestTransaction(async (tx) => {
      const { invoice } = await createInvoiceFixture(tx);
      const pdf = Buffer.from("%PDF-1.7\nInvoice fixture");
      await storage.uploadPdf(invoice.pdfKey, pdf);

      await expect(
        new DownloadInvoiceHandler(tx as PrismaService, storage).handle({
          id: invoice.id,
          isTest: invoice.isTest,
        }),
      ).resolves.toEqual({
        pdf: new Uint8Array(pdf),
        fileName: invoice.fileName,
      });
    });
  });

  it.each(["deleted", "outside the partition"] as const)(
    "does not download an invoice that is %s",
    async (state) => {
      await runInTestTransaction(async (tx) => {
        const { invoice } = await createInvoiceFixture(tx);
        if (state === "deleted") {
          await tx.invoice.update({
            where: { id: invoice.id },
            data: { deletedAt: new Date(), version: { increment: 1 } },
          });
        }

        await expect(
          new DownloadInvoiceHandler(tx as PrismaService, storage).handle({
            id: invoice.id,
            isTest: state === "outside the partition",
          }),
        ).rejects.toThrow(NotFoundException);
      });
    },
  );
});

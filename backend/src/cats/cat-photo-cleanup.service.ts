import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../database/prisma.service";
import { CatPhotoUrlService } from "./cat-photo-url.service";
import { INVOICE_PDF_PREFIX } from "../admin/invoice-pdf";

export type CatPhotoCleanupResult = {
  scanned: number;
  deleted: number;
  skippedReferenced: number;
  skippedRecent: number;
};

@Injectable()
export class CatPhotoCleanupService {
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly photoUrls: CatPhotoUrlService,
    private readonly config: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async cleanupDanglingPhotos(): Promise<CatPhotoCleanupResult> {
    if (this.isRunning)
      return { scanned: 0, deleted: 0, skippedReferenced: 0, skippedRecent: 0 };
    this.isRunning = true;
    try {
      const graceMs = this.getNumber(
        "S3_DANGLING_PHOTO_CLEANUP_GRACE_MS",
        24 * 60 * 60 * 1000,
      );
      const cutoff = Date.now() - graceMs;
      const [catObjects, invoiceObjects] = await Promise.all([
        this.photoUrls.listPhotoObjects(
          this.config.get<string>("S3_DANGLING_PHOTO_CLEANUP_PREFIX") ??
            "cats/",
        ),
        this.photoUrls.listPhotoObjects(INVOICE_PDF_PREFIX),
      ]);
      const [photoRows, documentRows, invoiceRows, catRows] = await Promise.all(
        [
          this.prisma.catPhoto.findMany({
            select: { key: true, previewKey: true },
          }),
          this.prisma.catDocument.findMany({ select: { key: true } }),
          this.prisma.invoice.findMany({ select: { pdfKey: true } }),
          this.prisma.cat.findMany({
            where: { primaryPhotoKey: { not: null } },
            select: { primaryPhotoKey: true },
          }),
        ],
      );
      const objects = new Map(
        [...catObjects, ...invoiceObjects].map((object) => [
          object.key,
          object,
        ]),
      );
      const referencedKeys = new Set<string>([
        ...photoRows.map((row) => row.key),
        ...photoRows
          .map((row) => row.previewKey)
          .filter((key): key is string => key !== null),
        ...documentRows.map((row) => row.key),
        ...invoiceRows.map((row) => row.pdfKey),
        ...catRows.map((row) => row.primaryPhotoKey).filter((x) => x !== null),
      ]);

      const result: CatPhotoCleanupResult = {
        scanned: objects.size,
        deleted: 0,
        skippedReferenced: 0,
        skippedRecent: 0,
      };
      for (const object of objects.values()) {
        if (referencedKeys.has(object.key)) {
          result.skippedReferenced += 1;
          continue;
        }
        if (!object.lastModified || object.lastModified.getTime() > cutoff) {
          result.skippedRecent += 1;
          continue;
        }
        await this.photoUrls.deletePhoto(object.key);
        result.deleted += 1;
      }
      return result;
    } finally {
      this.isRunning = false;
    }
  }

  private getNumber(name: string, fallback: number): number {
    const value = Number(this.config.get<string>(name) ?? process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  }
}

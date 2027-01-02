import { Injectable, NotFoundException } from "@nestjs/common";
import { CatPhotoUrlService } from "../cats/cat-photo-url.service";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class DownloadInvoiceHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: CatPhotoUrlService,
  ) {}

  async handle(query: { id: string; isTest: boolean }) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { ...query, deletedAt: null },
      select: { pdfKey: true, fileName: true },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    return {
      pdf: await this.storage.downloadPdf(invoice.pdfKey),
      fileName: invoice.fileName,
    };
  }
}

import { Admin } from "@/auth/decorators/minimum-role.decorator";
import { JwtAuthGuard } from "@/auth";
import {
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { InvoiceRecognitionHandler } from "./invoice-recognition.handler";
import { INVOICE_PDF_LIMIT } from "./invoice-pdf";

@Controller("admin/invoice-recognition")
@Admin()
@UseGuards(JwtAuthGuard)
export class InvoiceRecognitionController {
  constructor(private readonly handler: InvoiceRecognitionHandler) {}

  @Post()
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: INVOICE_PDF_LIMIT } }),
  )
  recognize(@UploadedFile() file: { buffer: Buffer } | undefined) {
    return this.handler.handle(file);
  }
}

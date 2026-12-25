import { Owner } from "@/auth/decorators/minimum-role.decorator";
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

@Controller("admin/invoice-recognition")
@Owner()
@UseGuards(JwtAuthGuard)
export class InvoiceRecognitionController {
  constructor(private readonly handler: InvoiceRecognitionHandler) {}

  @Post()
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  recognize(@UploadedFile() file: { buffer: Buffer } | undefined) {
    return this.handler.handle(file);
  }
}

import { BadRequestException } from "@nestjs/common";
import { PDFDocument } from "pdf-lib";

export const INVOICE_PDF_LIMIT = 10 * 1024 * 1024;
export const INVOICE_PDF_PREFIX = "invoices/";

export function invoicePdfLockKey(isTest: boolean, pdfHash: string) {
  return `invoice:${isTest}:${pdfHash}`;
}

export async function validateInvoicePdf(file: { buffer: Buffer } | undefined) {
  if (!file || file.buffer.subarray(0, 5).toString() !== "%PDF-") {
    throw new BadRequestException("Please upload a valid PDF file");
  }
  let pageCount: number;
  try {
    pageCount = (await PDFDocument.load(file.buffer)).getPageCount();
  } catch {
    throw new BadRequestException("Unable to read this PDF");
  }
  if (pageCount < 1 || pageCount > 20) {
    throw new BadRequestException("PDF must have between 1 and 20 pages");
  }
  return file.buffer;
}

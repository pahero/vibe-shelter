import { BadRequestException } from "@nestjs/common";
import { IsString } from "class-validator";

export type InvoiceUpload = { buffer: Buffer; originalname: string };
export type InvoiceLine = {
  catId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  total: string;
};

export function invoiceText(value: unknown, label: string, limit: number) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > limit
  ) {
    throw new BadRequestException(
      `${label} is required (maximum ${limit} characters)`,
    );
  }
  return value.trim();
}

function decimal(value: unknown, label: string, pattern: RegExp) {
  const text = invoiceText(value, label, 14);
  if (!pattern.test(text)) throw new BadRequestException(`${label} is invalid`);
  return text;
}

const money = /^-?\d{1,10}(?:\.\d{1,2})?$/;
const quantity = /^\d{1,9}(?:\.\d{1,3})?$/;

export function parseInvoicePositions<T>(
  rows: unknown,
  convert: (
    row: Record<string, unknown>,
    line: InvoiceLine,
    label: string,
  ) => T,
) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) {
    throw new BadRequestException(
      "An invoice must have between 1 and 500 positions",
    );
  }
  return rows.map((row: unknown, index) => {
    const label = `Position ${index + 1}`;
    if (typeof row !== "object" || row === null) {
      throw new BadRequestException(`${label} is invalid`);
    }
    const input = row as Record<string, unknown>;
    const count = decimal(input.quantity, `${label} quantity`, quantity);
    if (Number(count) <= 0)
      throw new BadRequestException(`${label} quantity must be positive`);
    return convert(
      input,
      {
        catId: invoiceText(input.catId, `${label} cat`, 128),
        description: invoiceText(
          input.description,
          `${label} description`,
          500,
        ),
        quantity: count,
        unitPrice: decimal(input.unitPrice, `${label} unit price`, money),
        total: decimal(input.total, `${label} total`, money),
      },
      label,
    );
  });
}

export class ImportInvoiceDto {
  @IsString()
  vetClinicId!: string;

  @IsString()
  organizationId!: string;

  @IsString()
  positions!: string;

  toCommand(
    file: InvoiceUpload | undefined,
    user: { id: string; isTest: boolean },
  ) {
    if (!file) throw new BadRequestException("Please upload a valid PDF file");
    let rows: unknown;
    try {
      rows = JSON.parse(this.positions) as unknown;
    } catch {
      throw new BadRequestException("Invoice positions must be valid JSON");
    }
    const positions = parseInvoicePositions(rows, (_row, line) => line);
    const baseName =
      file.originalname
        .split(/[\\/]/)
        .pop()
        ?.replace(/\p{Cc}/gu, "")
        .trim() || "invoice.pdf";
    return {
      pdf: file.buffer,
      fileName: `${baseName.replace(/\.pdf$/i, "").slice(0, 115)}.pdf`,
      vetClinicId: invoiceText(this.vetClinicId, "Vet clinic", 128),
      organizationId: invoiceText(this.organizationId, "Organization", 128),
      positions,
      actorUserId: user.id,
      isTest: user.isTest,
    };
  }
}

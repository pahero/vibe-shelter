import { IsArray, IsInt, IsString, Min } from "class-validator";
import { invoiceText, parseInvoicePositions } from "./import-invoice.dto";

export class UpdateInvoiceDto {
  @IsInt()
  @Min(0)
  version!: number;

  @IsString()
  vetClinicId!: string;

  @IsString()
  organizationId!: string;

  @IsArray()
  positions!: unknown[];

  toCommand(id: string, user: { id: string; isTest: boolean }) {
    return {
      id,
      version: this.version,
      vetClinicId: invoiceText(this.vetClinicId, "Vet clinic", 128),
      organizationId: invoiceText(this.organizationId, "Organization", 128),
      positions: parseInvoicePositions(this.positions, (row, line, label) => ({
        ...line,
        id: invoiceText(row.id, `${label} ID`, 128),
      })),
      actorUserId: user.id,
      isTest: user.isTest,
    };
  }
}

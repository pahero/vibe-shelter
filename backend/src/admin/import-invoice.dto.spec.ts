import { ImportInvoiceDto } from "./import-invoice.dto";

const user = { id: "admin", isTest: true };
const row = {
  catId: " cat ",
  description: " Treatment ",
  quantity: "1.25",
  unitPrice: "-10.50",
  total: "-13.13",
};
const pdf = Buffer.from("%PDF-");
const upload = { buffer: pdf, originalname: "path\\bill.PDF" };

function dto(positions = JSON.stringify([row])) {
  return Object.assign(new ImportInvoiceDto(), {
    vetClinicId: " clinic ",
    organizationId: " org ",
    positions,
  });
}

describe("ImportInvoiceDto", () => {
  it("normalizes the command without rounding decimal values", () => {
    expect(dto().toCommand(upload, user)).toEqual({
      pdf,
      fileName: "bill.pdf",
      vetClinicId: "clinic",
      organizationId: "org",
      positions: [{ ...row, catId: "cat", description: "Treatment" }],
      actorUserId: "admin",
      isTest: true,
    });
  });

  it("defaults an empty filename", () => {
    expect(
      dto().toCommand({ ...upload, originalname: " \u0000 " }, user).fileName,
    ).toBe("invoice.pdf");
  });

  it("rejects a missing file", () => {
    expect(() => dto().toCommand(undefined, user)).toThrow(
      "Please upload a valid PDF file",
    );
  });

  it.each([
    ["{", "valid JSON"],
    ["{}", "between 1 and 500"],
    ["[]", "between 1 and 500"],
    [
      JSON.stringify(Array.from({ length: 501 }, () => row)),
      "between 1 and 500",
    ],
    ["[1]", "Position 1 is invalid"],
    ["[null]", "Position 1 is invalid"],
  ])("rejects invalid positions input (%#)", (positions, message) => {
    expect(() => dto(positions).toCommand(upload, user)).toThrow(message);
  });

  it.each([
    [{ catId: " " }, "cat is required"],
    [{ description: "x".repeat(501) }, "description is required"],
    [{ quantity: "0" }, "quantity must be positive"],
    [{ quantity: "1.2543" }, "quantity is invalid"],
    [{ unitPrice: 1 }, "unit price is required"],
    [{ total: "10.999" }, "total is invalid"],
  ])("rejects incomplete or invalid position fields (%#)", (patch, message) => {
    expect(() =>
      dto(JSON.stringify([{ ...row, ...patch }])).toCommand(upload, user),
    ).toThrow(message);
  });

  it.each([
    ["vetClinicId", "Vet clinic"],
    ["organizationId", "Organization"],
  ] as const)("requires %s", (key, message) => {
    const input = dto();
    input[key] = " ";
    expect(() => input.toCommand(upload, user)).toThrow(
      `${message} is required`,
    );
  });
});

import { UpdateInvoiceDto } from "./update-invoice.dto";

describe("UpdateInvoiceDto", () => {
  it("normalizes the invoice edit and projects the actor", () => {
    const dto = Object.assign(new UpdateInvoiceDto(), {
      version: 2,
      organizationId: " org ",
      vetClinicId: " clinic ",
      positions: [
        {
          id: " line ",
          catId: " cat ",
          description: " Follow-up ",
          quantity: "2.5",
          unitPrice: "5",
          total: "12.50",
        },
      ],
    });
    expect(dto.toCommand("invoice", { id: "admin", isTest: true })).toEqual({
      id: "invoice",
      version: 2,
      organizationId: "org",
      vetClinicId: "clinic",
      positions: [
        {
          id: "line",
          catId: "cat",
          description: "Follow-up",
          quantity: "2.5",
          unitPrice: "5",
          total: "12.50",
        },
      ],
      actorUserId: "admin",
      isTest: true,
    });
  });
});

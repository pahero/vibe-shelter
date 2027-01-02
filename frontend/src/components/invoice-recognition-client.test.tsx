import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InvoiceRecognitionClient } from "./invoice-recognition-client";

const workspace = {
  clinics: [
    { id: "clinic", name: "Vet clinic" },
    { id: "other", name: "Other clinic" },
  ],
  organizations: [{ id: "org", name: "Organization" }],
  cats: [
    { id: "cat-1", name: "Poppy", nameNumber: 1 },
    { id: "cat-2", name: "Poppy", nameNumber: 2 },
  ],
  invoices: [],
};
const recognized = {
  positions: [
    { description: "Consultation", quantity: 1, unitPrice: 28, amount: 28 },
    {
      description: "Medication",
      quantity: null,
      unitPrice: 3.25,
      amount: null,
    },
  ],
};
const invoice = {
  id: "invoice-1",
  fileName: "invoice.pdf",
  deleted: false,
  organization: workspace.organizations[0],
  vetClinic: workspace.clinics[0],
};
const invoiceDetail = {
  ...invoice,
  version: 3,
  positions: [
    {
      id: "line-1",
      catId: "cat-1",
      cat: workspace.cats[0],
      description: "Consultation",
      quantity: "1",
      unitPrice: "28",
      total: "28",
    },
  ],
};

async function selectPdf() {
  fireEvent.change(await screen.findByLabelText(/^Vet clinic/), {
    target: { value: "clinic" },
  });
  fireEvent.change(screen.getByLabelText(/^PDF file/), {
    target: {
      files: [new File(["pdf"], "invoice.pdf", { type: "application/pdf" })],
    },
  });
  submitRecognition();
}

function submitRecognition() {
  const button = screen.getByRole("button", { name: "Recognize positions" });
  expect(button).toBeEnabled();
  fireEvent.submit(button.closest("form")!);
}

describe("InvoiceRecognitionClient", () => {
  it("shows deleted invoices on request and restores the original download and edit actions", async () => {
    const deletedInvoice = {
      ...invoice,
      id: "deleted-1",
      fileName: "archived.pdf",
      deleted: true,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ ...workspace, invoices: [invoice] }),
      )
      .mockResolvedValueOnce(
        Response.json({ ...workspace, invoices: [invoice, deletedInvoice] }),
      )
      .mockResolvedValueOnce(Response.json({ id: deletedInvoice.id }))
      .mockResolvedValueOnce(
        Response.json({
          ...workspace,
          invoices: [invoice, { ...deletedInvoice, deleted: false }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...workspace,
          invoices: [invoice, { ...deletedInvoice, deleted: false }],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(<InvoiceRecognitionClient />);
    const toggle = await screen.findByRole("checkbox", {
      name: "Show deleted invoices",
    });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByText("archived.pdf")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const restore = await screen.findByRole("button", {
      name: "Restore archived.pdf",
    });
    expect(fetchMock.mock.calls[1][0]).toContain(
      "/api/invoices?includeDeleted=true",
    );
    expect(screen.getByText("Deleted")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Download archived.pdf" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit archived.pdf" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit invoice.pdf" }),
    ).toBeEnabled();

    fireEvent.click(restore);
    expect(await screen.findByText("Invoice restored.")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Download archived.pdf" }),
    ).toHaveAttribute("href", expect.stringContaining("/deleted-1/pdf"));
    expect(
      screen.getByRole("button", { name: "Edit archived.pdf" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Restore archived.pdf" }),
    ).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[2][0]).toContain(
      "/api/invoices/deleted-1/restore",
    );
    expect(fetchMock.mock.calls[2][1].method).toBe("POST");

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(
      screen.getByRole("link", { name: "Download archived.pdf" }),
    ).toBeInTheDocument();
  });

  it("shows a restore conflict and hides deleted rows when the checkbox is cleared", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(workspace))
        .mockResolvedValueOnce(
          Response.json({
            ...workspace,
            invoices: [{ ...invoice, deleted: true }],
          }),
        )
        .mockResolvedValueOnce(
          Response.json(
            {
              message: "Delete the active copy before restoring this invoice.",
            },
            { status: 409 },
          ),
        )
        .mockResolvedValueOnce(Response.json(workspace)),
    );
    render(<InvoiceRecognitionClient />);
    const toggle = await screen.findByRole("checkbox", {
      name: "Show deleted invoices",
    });
    fireEvent.click(toggle);
    fireEvent.click(
      await screen.findByRole("button", { name: "Restore invoice.pdf" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Delete the active copy before restoring this invoice.",
    );
    expect(
      screen.getByRole("button", { name: "Restore invoice.pdf" }),
    ).toBeEnabled();
    fireEvent.click(toggle);
    expect(
      screen.queryByRole("button", { name: "Restore invoice.pdf" }),
    ).not.toBeInTheDocument();
  });

  it("edits a saved invoice with its current version and keeps the original download link", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ ...workspace, invoices: [invoice] }),
      )
      .mockResolvedValueOnce(Response.json(invoiceDetail))
      .mockResolvedValueOnce(Response.json({ id: invoice.id }))
      .mockResolvedValueOnce(
        Response.json({
          ...workspace,
          invoices: [{ ...invoice, vetClinic: workspace.clinics[1] }],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(<InvoiceRecognitionClient />);
    const edit = await screen.findByRole("button", {
      name: "Edit invoice.pdf",
    });
    expect(edit).toHaveAttribute("title", "Edit invoice.pdf");
    fireEvent.click(edit);
    expect(
      await screen.findByRole("heading", { name: "Edit invoice: invoice.pdf" }),
    ).toHaveFocus();
    expect(screen.getByLabelText(/^Description/)).toHaveValue("Consultation");
    fireEvent.change(screen.getByLabelText(/^Vet clinic/), {
      target: { value: "other" },
    });
    fireEvent.change(screen.getByLabelText(/^Cat/), {
      target: { value: "cat-2" },
    });
    fireEvent.change(screen.getByLabelText(/^Description/), {
      target: { value: "Follow-up" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Invoice updated.")).toBeInTheDocument();
    expect(
      await screen.findByText("Other clinic · Organization"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Download invoice.pdf" }),
    ).toHaveAttribute("href", expect.stringContaining("/invoice-1/pdf"));
    expect(fetchMock.mock.calls[2][1].method).toBe("PATCH");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      version: 3,
      vetClinicId: "other",
      organizationId: "org",
      positions: [
        {
          id: "line-1",
          catId: "cat-2",
          description: "Follow-up",
          quantity: "1",
          unitPrice: "28",
          total: "28",
        },
      ],
    });
  });

  it("keeps an edit open on conflict and allows the user to cancel", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ ...workspace, invoices: [invoice] }),
        )
        .mockResolvedValueOnce(Response.json(invoiceDetail))
        .mockResolvedValueOnce(
          Response.json(
            { message: "This invoice has changed." },
            { status: 409 },
          ),
        ),
    );
    render(<InvoiceRecognitionClient />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit invoice.pdf" }),
    );
    fireEvent.change(await screen.findByLabelText(/^Description/), {
      target: { value: "Unsubmitted" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This invoice has changed.",
    );
    expect(screen.getByLabelText(/^Description/)).toHaveValue("Unsubmitted");
    fireEvent.click(screen.getByRole("button", { name: "Cancel editing" }));
    expect(screen.queryByLabelText(/^Description/)).not.toBeInTheDocument();
  });

  it("requires confirmation before deleting an invoice and removes it after success", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ ...workspace, invoices: [invoice] }),
      )
      .mockResolvedValueOnce(
        Response.json({ message: "Could not delete" }, { status: 500 }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(workspace));
    vi.stubGlobal("fetch", fetchMock);
    render(<InvoiceRecognitionClient />);
    const remove = await screen.findByRole("button", {
      name: "Delete invoice.pdf",
    });
    expect(remove).toHaveAttribute("title", "Delete invoice.pdf");
    fireEvent.click(remove);
    expect(
      screen.getByText("Delete invoice.pdf and its cat transactions?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel deletion" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not delete",
    );
    expect(
      screen.getByRole("link", { name: "Download invoice.pdf" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm deletion" }));
    expect(await screen.findByText("Invoice deleted.")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Download invoice.pdf" }),
    ).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[2][0]).toContain("/api/invoices/invoice-1");
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
  });

  it("requires a clinic, organization and cat for each position, then saves reviewed values and links the PDF", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json(workspace))
      .mockResolvedValueOnce(Response.json(recognized))
      .mockResolvedValueOnce(
        Response.json({ id: "invoice-1" }, { status: 201 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...workspace,
          invoices: [
            {
              id: "invoice-1",
              fileName: "invoice.pdf",
              organization: { name: "Organization" },
              vetClinic: { name: "Vet clinic" },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(<InvoiceRecognitionClient />);
    expect(await screen.findByLabelText(/^Vet clinic/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^PDF file/)).not.toBeInTheDocument();

    await selectPdf();
    expect(screen.getByText(/OCR charges may apply/i)).toBeInTheDocument();
    const first = within(
      await screen.findByRole("group", { name: "Position 1" }),
    );
    const second = within(screen.getByRole("group", { name: "Position 2" }));
    const save = screen.getByRole("button", { name: "Import invoice" });
    expect(first.getByLabelText(/^Description/)).toHaveValue("Consultation");
    expect(second.getByLabelText(/^Quantity/)).toHaveValue(null);
    expect(save).toBeDisabled();
    fireEvent.change(first.getByLabelText(/^Cat/), {
      target: { value: "cat-1" },
    });
    fireEvent.change(screen.getByLabelText(/^Organization/), {
      target: { value: "org" },
    });
    fireEvent.change(second.getByLabelText(/^Quantity/), {
      target: { value: "2" },
    });
    fireEvent.change(second.getByLabelText(/^Line total/), {
      target: { value: "6.50" },
    });
    expect(save).toBeDisabled();
    fireEvent.change(second.getByLabelText(/^Cat/), {
      target: { value: "cat-2" },
    });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    expect(
      await screen.findByRole("link", { name: "Download PDF" }),
    ).toHaveAttribute(
      "href",
      expect.stringContaining("/api/invoices/invoice-1/pdf"),
    );
    expect(
      await screen.findByRole("link", { name: "Download invoice.pdf" }),
    ).toBeInTheDocument();
    const request = fetchMock.mock.calls[2][1].body as FormData;
    expect(request.get("organizationId")).toBe("org");
    expect(request.get("vetClinicId")).toBe("clinic");
    expect(request.get("file")).toMatchObject({ name: "invoice.pdf" });
    expect(JSON.parse(String(request.get("positions")))).toEqual([
      {
        description: "Consultation",
        catId: "cat-1",
        quantity: "1",
        unitPrice: "28",
        total: "28",
      },
      {
        description: "Medication",
        catId: "cat-2",
        quantity: "2",
        unitPrice: "3.25",
        total: "6.50",
      },
    ]);
  });

  it("shows a provider error then allows recognition to be retried", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(workspace))
        .mockResolvedValueOnce(
          Response.json({ message: "Unavailable" }, { status: 503 }),
        )
        .mockResolvedValueOnce(Response.json({ positions: [] })),
    );
    render(<InvoiceRecognitionClient />);
    await selectPdf();
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    submitRecognition();
    expect(
      await screen.findByText("No invoice positions found."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Import invoice" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the review on a duplicate conflict and clears it when the clinic changes", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(workspace))
        .mockResolvedValueOnce(
          Response.json({ positions: recognized.positions.slice(0, 1) }),
        )
        .mockResolvedValueOnce(
          Response.json(
            { message: "This PDF has already been imported" },
            { status: 409 },
          ),
        ),
    );
    render(<InvoiceRecognitionClient />);
    await selectPdf();
    fireEvent.change(await screen.findByLabelText(/^Cat/), {
      target: { value: "cat-1" },
    });
    fireEvent.change(screen.getByLabelText(/^Organization/), {
      target: { value: "org" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Import invoice" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This PDF has already been imported",
    );
    expect(screen.getByLabelText(/^Cat/)).toHaveValue("cat-1");
    fireEvent.change(screen.getByLabelText(/^Vet clinic/), {
      target: { value: "other" },
    });
    expect(screen.queryByLabelText(/^Cat/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Recognize positions" }),
    ).toBeDisabled();
  });
});

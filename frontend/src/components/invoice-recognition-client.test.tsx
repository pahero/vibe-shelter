import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InvoiceRecognitionClient } from "./invoice-recognition-client";

describe("InvoiceRecognitionClient", () => {
  it("uploads a PDF and displays positions", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        positions: [
          {
            description: "Consultation",
            quantity: 1,
            unitPrice: 28,
            amount: 28,
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<InvoiceRecognitionClient />);
    expect(screen.getByText(/OCR charges may apply/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/PDF file/), {
      target: {
        files: [new File(["pdf"], "invoice.pdf", { type: "application/pdf" })],
      },
    });
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Recognize positions" })
        .closest("form")!,
    );
    expect(await screen.findByText("Consultation")).toBeInTheDocument();
    expect(screen.queryByText("Extracted PDF text")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("shows a provider error", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ message: "Unavailable" }, { status: 503 }),
        ),
    );
    render(<InvoiceRecognitionClient />);
    fireEvent.change(screen.getByLabelText(/PDF file/), {
      target: {
        files: [new File(["pdf"], "invoice.pdf", { type: "application/pdf" })],
      },
    });
    fireEvent.submit(
      screen
        .getByRole("button", { name: "Recognize positions" })
        .closest("form")!,
    );
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Unavailable"),
    );
  });
});

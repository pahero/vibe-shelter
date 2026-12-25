"use client";

import { FormEvent, useState } from "react";
import { authenticatedFetch, BACKEND_URL } from "@/lib/backend";

type Result = {
  positions: Array<{
    description: string;
    quantity: number | null;
    unitPrice: number | null;
    amount: number | null;
  }>;
};

export function InvoiceRecognitionClient() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await authenticatedFetch(
        `${BACKEND_URL}/admin/invoice-recognition`,
        {
          method: "POST",
          body,
        },
      );
      if (!response.ok) {
        const data = (await response.json()) as { message?: string };
        throw new Error(data.message || "Invoice recognition failed");
      }
      setResult((await response.json()) as Result);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Invoice recognition failed",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-[#d4c7b4] bg-white/75 p-4">
      <h2 className="text-lg font-semibold">Invoice recognition prototype</h2>
      <p className="text-sm text-gray-600">
        The PDF is sent to OpenRouter and Mistral OCR for processing; OCR
        charges may apply. Review all results against the original document.
      </p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
        <label className="grid gap-1 text-sm font-medium">
          <span>
            PDF file <span className="text-red-600">*</span>
          </span>
          <input
            required
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setResult(null);
              setError(null);
            }}
          />
        </label>
        <button
          disabled={!file || loading}
          className="rounded-xl bg-[#d05a2c] px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {loading ? "Recognizing..." : "Recognize positions"}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {result && (
        <div className="space-y-3">
          <h3 className="font-semibold">Recognized positions</h3>
          {result.positions.length === 0 ? (
            <p>No positions found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Quantity</th>
                    <th>Unit price</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {result.positions.map((position, index) => (
                    <tr key={index} className="border-t border-[#d4c7b4]">
                      <td className="py-2">{position.description}</td>
                      <td className="py-2">{position.quantity ?? "—"}</td>
                      <td className="py-2">{position.unitPrice ?? "—"}</td>
                      <td className="py-2">{position.amount ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

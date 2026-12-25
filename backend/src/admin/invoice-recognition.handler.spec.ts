import { InvoiceRecognitionHandler } from "./invoice-recognition.handler";
import { PDFDocument } from "pdf-lib";

function pdf(text: string, hiddenText = ""): Buffer {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET BT /F1 12 Tf 3 Tr 40 650 Td (${hiddenText}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let document = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  document += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  document += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(document);
}

describe("InvoiceRecognitionHandler", () => {
  const handler = new InvoiceRecognitionHandler();

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("rejects missing files", async () => {
    await expect(handler.handle(undefined)).rejects.toThrow("valid PDF");
  });

  it("rejects invalid PDFs", async () => {
    await expect(
      handler.handle({ buffer: Buffer.from("%PDF-invalid") }),
    ).rejects.toThrow("Unable to read");
  });

  it("rejects files that are not PDFs", async () => {
    await expect(
      handler.handle({ buffer: Buffer.from("not a PDF") }),
    ).rejects.toThrow("valid PDF");
  });

  it("rejects PDFs without pages", async () => {
    const document = await PDFDocument.create();
    await expect(
      handler.handle({
        buffer: Buffer.from(await document.save({ addDefaultPage: false })),
      }),
    ).rejects.toThrow("between 1 and 20 pages");
  });

  it("rejects PDFs over the page limit", async () => {
    const document = await PDFDocument.create();
    for (let i = 0; i < 21; i++) document.addPage();
    await expect(
      handler.handle({ buffer: Buffer.from(await document.save()) }),
    ).rejects.toThrow("between 1 and 20 pages");
  });

  it("reports missing provider configuration", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    vi.stubEnv("OPENROUTER_MODEL", "");
    await expect(
      handler.handle({ buffer: pdf("Consultation 1 28.00") }),
    ).rejects.toThrow("OPENROUTER_API_KEY");
  });

  it("sends the original PDF to OpenRouter OCR and returns positions", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    vi.stubEnv("OPENROUTER_MODEL", "test/model");
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                positions: [
                  {
                    description: "Consultation",
                    quantity: 1,
                    unitPrice: 28,
                    amount: 28,
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const buffer = pdf("Consultation 1 28.00", "Hidden duplicate");
    const result = await handler.handle({ buffer });
    expect(result.positions).toEqual([
      { description: "Consultation", quantity: 1, unitPrice: 28, amount: 28 },
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(String(request.body)) as {
      messages: Array<{ content: unknown }>;
      plugins: unknown;
    };
    const content = body.messages[1].content as Array<{
      type: string;
      file?: { filename: string; file_data: string };
    }>;
    expect(content[1]).toEqual({
      type: "file",
      file: {
        filename: "invoice.pdf",
        file_data: `data:application/pdf;base64,${buffer.toString("base64")}`,
      },
    });
    expect(body.plugins).toEqual([
      { id: "file-parser", pdf: { engine: "mistral-ocr" } },
    ]);
  });

  it("rejects malformed provider positions", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    vi.stubEnv("OPENROUTER_MODEL", "test/model");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          choices: [
            {
              message: {
                content:
                  '{"positions":[{"description":"test","quantity":"one"}]}',
              },
            },
          ],
        }),
      ),
    );
    await expect(handler.handle({ buffer: pdf("Invoice") })).rejects.toThrow(
      "invalid positions",
    );
  });

  it("reports provider errors", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    vi.stubEnv("OPENROUTER_MODEL", "test/model");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 500 })),
    );
    await expect(handler.handle({ buffer: pdf("Invoice") })).rejects.toThrow(
      "Invoice recognition provider failed",
    );
  });

  it("reports an invalid provider response", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test");
    vi.stubEnv("OPENROUTER_MODEL", "test/model");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    await expect(handler.handle({ buffer: pdf("Invoice") })).rejects.toThrow(
      "Invoice recognition provider failed",
    );
  });
});

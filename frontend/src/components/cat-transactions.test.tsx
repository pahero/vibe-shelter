import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CatTransactions } from "./cat-transactions";

const totals = [
  { organizationId: "org-1", organizationName: "Rescue", balance: "15.50" },
  { organizationId: "org-2", organizationName: "Partner", balance: "-5.25" },
  { organizationId: "org-3", organizationName: "Settled", balance: "0" },
];

describe("CatTransactions", () => {
  it("shows exact balances across all pages, marks positive debt, and paginates", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: "1",
              description: "Consultation",
              organizationName: "Rescue",
              vetClinicName: "Clinic",
              quantity: "10.000",
              unitPrice: "12.34",
              total: "123.40",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          total: 21,
          skip: 0,
          limit: 20,
          balance: "10.25",
          organizationBalances: totals,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: "2",
              description: "Adjustment",
              organizationName: "Partner",
              vetClinicName: "Clinic",
              quantity: "1.250",
              unitPrice: "-5.25",
              total: "-5.25",
              createdAt: "2026-01-02T00:00:00.000Z",
            },
          ],
          total: 21,
          skip: 20,
          limit: 20,
          balance: "10.25",
          organizationBalances: totals,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(<CatTransactions catId="cat-1" />);
    const row = await screen.findByRole("row", { name: /Consultation/ });
    expect(within(row).getByText("10")).toBeInTheDocument();
    expect(within(row).getByText("€123.40")).toBeInTheDocument();
    expect(screen.getByText("€10.25")).toBeInTheDocument();
    expect(screen.getByText("€15.50")).toBeInTheDocument();
    expect(screen.getByText("-€5.25")).toBeInTheDocument();
    expect(screen.getAllByText("Debt")).toHaveLength(2);
    expect(screen.getByText("Credit")).toBeInTheDocument();
    expect(screen.getByText("No debt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Adjustment")).toBeInTheDocument();
    expect(screen.getByText("1.25")).toBeInTheDocument();
    expect(screen.getByText("€10.25")).toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toContain("skip=20&limit=20");
  });

  it("shows an empty balance and allows retrying a failed request", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({ message: "Unavailable" }, { status: 503 }),
        )
        .mockResolvedValueOnce(
          Response.json({
            data: [],
            total: 0,
            skip: 0,
            limit: 20,
            balance: "0",
            organizationBalances: [],
          }),
        ),
    );
    render(<CatTransactions catId="cat" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("No transactions for this cat."),
    ).toBeInTheDocument();
    expect(screen.getByText("€0.00")).toBeInTheDocument();
    expect(screen.getByText("No debt")).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "List pagination" }),
    ).not.toBeInTheDocument();
  });
});

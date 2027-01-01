"use client";

import { useEffect, useState } from "react";
import { PaginationControls } from "@/components/pagination-controls";
import { catsApi, type CatTransactionsResponse } from "@/lib/api";
import { ApiErrorHandler, formatDateShort } from "@/lib/utils";

const pageSize = 20;
function formatAmount(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  const negative = whole.startsWith("-");
  const integer = BigInt(negative ? whole.slice(1) : whole);
  return `${negative ? "-" : ""}€${integer.toLocaleString("en-US")}.${fraction.padEnd(2, "0")}`;
}

function Balance({ amount }: { amount: string }) {
  const sign = Number(amount);
  const label = sign > 0 ? "Debt" : sign < 0 ? "Credit" : "No debt";
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className="font-semibold tabular-nums">{formatAmount(amount)}</span>
      <span
        className={`text-xs font-medium ${sign > 0 ? "text-red-700" : "text-[#6d6a66]"}`}
      >
        {label}
      </span>
    </span>
  );
}

export function CatTransactions({ catId }: { catId: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CatTransactionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    catsApi
      .listTransactions(
        catId,
        { skip: (page - 1) * pageSize, limit: pageSize },
        controller.signal,
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(response.total / pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult(response);
        setIsLoading(false);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(ApiErrorHandler.handle(reason));
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [catId, page, retry]);

  return (
    <section
      id="transactions"
      aria-labelledby="cat-transactions-heading"
      className="space-y-4 rounded-2xl border border-[#d4c7b4] bg-white/75 p-4"
    >
      <h2 id="cat-transactions-heading" className="text-lg font-semibold">
        Transactions
      </h2>
      {result && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#d4c7b4] bg-[#fff8ee] p-3">
            <p className="text-sm text-[#6d6a66]">
              Total balance across all transactions
            </p>
            <Balance amount={result.balance} />
          </div>
          {result.organizationBalances.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">Balance by organization</h3>
              <dl className="divide-y divide-[#d4c7b4] text-sm">
                {result.organizationBalances.map((organization) => (
                  <div
                    key={organization.organizationId}
                    className="flex items-baseline justify-between gap-3 py-2"
                  >
                    <dt>{organization.organizationName}</dt>
                    <dd className="text-right">
                      <Balance amount={organization.balance} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      )}
      {isLoading && (
        <p role="status" className="text-sm text-[#6d6a66]">
          Loading transactions…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setRetry((value) => value + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {!isLoading &&
        !error &&
        result &&
        (result.total === 0 ? (
          <p className="text-sm text-[#6d6a66]">
            No transactions for this cat.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-[#d4c7b4]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#d05a2c]/10 text-[#6d6a66]">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Date
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Description
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Organization
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Vet clinic
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Quantity
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right whitespace-nowrap"
                    >
                      Unit price
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d4c7b4]">
                  {result.data.map((transaction) => (
                    <tr key={transaction.id}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {formatDateShort(transaction.createdAt)}
                      </td>
                      <td className="px-3 py-2">{transaction.description}</td>
                      <td className="px-3 py-2">
                        {transaction.organizationName}
                      </td>
                      <td className="px-3 py-2">{transaction.vetClinicName}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {transaction.quantity.includes(".")
                          ? transaction.quantity
                              .replace(/0+$/, "")
                              .replace(/\.$/, "")
                          : transaction.quantity}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {formatAmount(transaction.unitPrice)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap font-medium tabular-nums">
                        {formatAmount(transaction.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={page}
              pageSize={pageSize}
              totalItems={result.total}
              onPageChange={setPage}
            />
          </>
        ))}
    </section>
  );
}

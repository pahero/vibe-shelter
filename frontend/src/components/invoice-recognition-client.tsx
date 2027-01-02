"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { faPen, faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { authenticatedFetch, BACKEND_URL } from "@/lib/backend";

type Option = { id: string; name: string };
type CatOption = Option & { nameNumber: number };
type Invoice = {
  id: string;
  fileName: string;
  deleted: boolean;
  vetClinic: { name: string };
  organization: { name: string };
};
type InvoiceWorkspace = {
  clinics: Option[];
  organizations: Option[];
  cats: CatOption[];
  invoices: Invoice[];
};
type RecognizedPosition = {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number | null;
};
type Position = {
  catId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  total: string;
};
type EditablePosition = Position & { id: string };
type InvoiceDetail = {
  id: string;
  version: number;
  fileName: string;
  organization: Option;
  vetClinic: Option;
  positions: Array<EditablePosition & { cat: CatOption }>;
};
type EditDraft = Omit<InvoiceDetail, "positions"> & {
  positions: EditablePosition[];
  organizationId: string;
  vetClinicId: string;
  originalCats: CatOption[];
};

const invoiceUrl = `${BACKEND_URL}/api/invoices`;
const controlClass =
  "min-h-10 rounded-lg border border-[#d4c7b4] bg-white px-2";
const labelClass = "grid gap-1 text-sm font-medium";
const buttonClass =
  "rounded-xl bg-[#d05a2c] px-4 py-2 font-semibold text-white disabled:opacity-60";
const iconButtonClass =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d4c7b4] bg-white hover:bg-[#fff3e5] disabled:opacity-60";

function includeOriginalOptions<T extends Option>(active: T[], original: T[]) {
  const options = new Map(active.map((option) => [option.id, option]));
  for (const option of original) {
    if (!options.has(option.id)) options.set(option.id, option);
  }
  return [...options.values()];
}

function RequiredLabel({ text }: { text: string }) {
  return (
    <span>
      {text}{" "}
      <span className="text-red-600" aria-hidden="true">
        *
      </span>
    </span>
  );
}

async function invoiceRequest<T>(
  url: string,
  fallback: string,
  init?: RequestInit,
): Promise<T> {
  const response = await authenticatedFetch(url, init);
  if (!response.ok) {
    const data = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const message = data?.message;
    throw new Error(
      Array.isArray(message) ? message.join(". ") : message || fallback,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function InvoiceRecognitionClient() {
  const [workspace, setWorkspace] = useState<InvoiceWorkspace | null>(null);
  const [vetClinicId, setVetClinicId] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [positions, setPositions] = useState<Position[] | null>(null);
  const [error, setError] = useState("");
  const [workspaceError, setWorkspaceError] = useState("");
  const [savedId, setSavedId] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [deleting, setDeleting] = useState<Invoice | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const editHeading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<
    "recognizing" | "saving" | "loading-edit" | "deleting" | "restoring" | null
  >(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const url = showDeleted ? `${invoiceUrl}?includeDeleted=true` : invoiceUrl;
    invoiceRequest<InvoiceWorkspace>(url, "Could not load invoices", {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setWorkspace(data);
        setWorkspaceError("");
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setWorkspaceError(reason.message);
      });
    return () => controller.abort();
  }, [refresh, showDeleted]);

  const editingId = editing?.id;
  useEffect(() => {
    if (editingId) editHeading.current?.focus();
  }, [editingId]);

  function resetReview() {
    setPositions(null);
    setError("");
    setSavedId("");
    setNotice("");
  }

  async function recognize(event: FormEvent) {
    event.preventDefault();
    if (!vetClinicId || !file || busy) return;
    resetReview();
    setBusy("recognizing");
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await invoiceRequest<{ positions: RecognizedPosition[] }>(
        `${BACKEND_URL}/admin/invoice-recognition`,
        "Invoice recognition failed",
        { method: "POST", body },
      );
      setPositions(
        result.positions.map((position) => ({
          catId: "",
          description: position.description,
          quantity: position.quantity?.toString() ?? "",
          unitPrice: position.unitPrice?.toString() ?? "",
          total: position.amount?.toString() ?? "",
        })),
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Invoice recognition failed",
      );
    } finally {
      setBusy(null);
    }
  }

  function updatePosition(index: number, field: keyof Position, value: string) {
    if (editing) {
      setEditing({
        ...editing,
        positions: editing.positions.map((row, rowIndex) =>
          rowIndex === index ? { ...row, [field]: value } : row,
        ),
      });
      return;
    }
    setPositions(
      (current) =>
        current?.map((row, rowIndex) =>
          rowIndex === index ? { ...row, [field]: value } : row,
        ) ?? null,
    );
  }

  const reviewPositions = editing?.positions ?? positions;
  const visibleInvoices =
    workspace?.invoices.filter((invoice) => showDeleted || !invoice.deleted) ??
    [];
  const invoiceActionsDisabled =
    busy !== null || editing !== null || deleting !== null;
  const selectedOrganizationId = editing?.organizationId ?? organizationId;
  const catOptions = includeOriginalOptions(
    workspace?.cats ?? [],
    editing?.originalCats ?? [],
  );
  const canSave = Boolean(
    selectedOrganizationId &&
    (editing?.vetClinicId ?? vetClinicId) &&
    reviewPositions?.length &&
    reviewPositions.every((row) =>
      Object.values(row).every((value) => value.trim()),
    ),
  );

  async function beginEdit(invoice: Invoice) {
    setBusy("loading-edit");
    setError("");
    setNotice("");
    try {
      const { positions, ...details } = await invoiceRequest<InvoiceDetail>(
        `${invoiceUrl}/${encodeURIComponent(invoice.id)}`,
        "Could not load the invoice",
      );
      setEditing({
        ...details,
        organizationId: details.organization.id,
        vetClinicId: details.vetClinic.id,
        originalCats: positions.map((position) => position.cat),
        positions: positions.map(({ cat: _cat, ...position }) => position),
      });
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not load the invoice",
      );
    } finally {
      setBusy(null);
    }
  }

  async function deleteInvoice(invoice: Invoice) {
    setBusy("deleting");
    setError("");
    try {
      await invoiceRequest<void>(
        `${invoiceUrl}/${encodeURIComponent(invoice.id)}`,
        "Could not delete the invoice",
        { method: "DELETE" },
      );
      setDeleting(null);
      setSavedId((current) => (current === invoice.id ? "" : current));
      setWorkspace(
        (current) =>
          current && {
            ...current,
            invoices: current.invoices.map((item) =>
              item.id === invoice.id ? { ...item, deleted: true } : item,
            ),
          },
      );
      setNotice("Invoice deleted.");
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not delete the invoice",
      );
    } finally {
      setBusy(null);
    }
  }

  async function restoreInvoice(invoice: Invoice) {
    setBusy("restoring");
    setNotice("");
    setError("");
    try {
      await invoiceRequest<{ id: string }>(
        `${invoiceUrl}/${encodeURIComponent(invoice.id)}/restore`,
        "Could not restore the invoice",
        { method: "POST" },
      );
      setWorkspace(
        (current) =>
          current && {
            ...current,
            invoices: current.invoices.map((item) =>
              item.id === invoice.id ? { ...item, deleted: false } : item,
            ),
          },
      );
      setNotice("Invoice restored.");
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not restore the invoice",
      );
    } finally {
      setBusy(null);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave || (!editing && !file) || busy) return;
    setBusy("saving");
    setError("");
    try {
      if (editing) {
        await invoiceRequest<{ id: string }>(
          `${invoiceUrl}/${encodeURIComponent(editing.id)}`,
          "Invoice update failed",
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: editing.version,
              vetClinicId: editing.vetClinicId,
              organizationId: editing.organizationId,
              positions: editing.positions,
            }),
          },
        );
        setEditing(null);
        setNotice("Invoice updated.");
        setRefresh((value) => value + 1);
        return;
      }
      if (!file) return;
      const body = new FormData();
      body.append("vetClinicId", vetClinicId);
      body.append("organizationId", organizationId);
      body.append("positions", JSON.stringify(positions));
      body.append("file", file);
      const { id } = await invoiceRequest<{ id: string }>(
        invoiceUrl,
        "Invoice import failed",
        { method: "POST", body },
      );
      setSavedId(id);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setPositions(null);
      setOrganizationId("");
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not save the invoice",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-[#d4c7b4] bg-white/75 p-4">
      <h2 className="text-lg font-semibold">Import clinic invoice</h2>
      {workspaceError && (
        <p role="alert">
          {workspaceError}{" "}
          <button
            type="button"
            className="underline"
            onClick={() => setRefresh((value) => value + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {!workspace && !workspaceError && <p role="status">Loading invoices…</p>}
      {workspace && (
        <>
          {!editing && (
            <form onSubmit={recognize}>
              <fieldset disabled={busy !== null} className="space-y-3">
                <label className={labelClass}>
                  <RequiredLabel text="Vet clinic" />
                  <select
                    required
                    className={controlClass}
                    value={vetClinicId}
                    onChange={(event) => {
                      setVetClinicId(event.target.value);
                      setFile(null);
                      if (fileInput.current) fileInput.current.value = "";
                      resetReview();
                    }}
                  >
                    <option value="">Select a clinic</option>
                    {workspace.clinics.map((clinic) => (
                      <option key={clinic.id} value={clinic.id}>
                        {clinic.name}
                      </option>
                    ))}
                  </select>
                </label>
                {workspace.clinics.length === 0 && (
                  <p>
                    Add a vet clinic in Organizations and vet clinics to import
                    an invoice.
                  </p>
                )}
                {vetClinicId && (
                  <>
                    <p className="text-sm text-gray-600">
                      The PDF is sent to OpenRouter and Mistral OCR for
                      processing; OCR charges may apply. Review all positions
                      against the original invoice.
                    </p>
                    <label className={labelClass}>
                      <RequiredLabel text="PDF file" />
                      <input
                        ref={fileInput}
                        required
                        type="file"
                        accept=".pdf,application/pdf"
                        onChange={(event) => {
                          setFile(event.target.files?.[0] ?? null);
                          resetReview();
                        }}
                      />
                    </label>
                    <button
                      disabled={!file || busy !== null}
                      className={buttonClass}
                    >
                      {busy === "recognizing"
                        ? "Recognizing…"
                        : "Recognize positions"}
                    </button>
                  </>
                )}
              </fieldset>
            </form>
          )}

          {!editing && positions?.length === 0 && (
            <p role="status">No invoice positions found.</p>
          )}
          {reviewPositions && reviewPositions.length > 0 && (
            <form onSubmit={save} className="space-y-3">
              <h3 className="font-semibold" tabIndex={-1} ref={editHeading}>
                {editing
                  ? `Edit invoice: ${editing.fileName}`
                  : "Review invoice positions"}
              </h3>
              <fieldset disabled={busy !== null} className="space-y-3">
                {editing && (
                  <label className={labelClass}>
                    <RequiredLabel text="Vet clinic" />
                    <select
                      required
                      className={controlClass}
                      value={editing.vetClinicId}
                      onChange={(event) =>
                        setEditing({
                          ...editing,
                          vetClinicId: event.target.value,
                        })
                      }
                    >
                      {includeOriginalOptions(workspace.clinics, [
                        editing.vetClinic,
                      ]).map((clinic) => (
                        <option key={clinic.id} value={clinic.id}>
                          {clinic.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className={labelClass}>
                  <RequiredLabel text="Organization" />
                  <select
                    required
                    className={controlClass}
                    value={selectedOrganizationId}
                    onChange={(event) =>
                      editing
                        ? setEditing({
                            ...editing,
                            organizationId: event.target.value,
                          })
                        : setOrganizationId(event.target.value)
                    }
                  >
                    <option value="">Select an organization</option>
                    {includeOriginalOptions(
                      workspace.organizations,
                      editing ? [editing.organization] : [],
                    ).map((organization) => (
                      <option key={organization.id} value={organization.id}>
                        {organization.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!editing && workspace.organizations.length === 0 && (
                  <p>
                    Add an organization in Organizations and vet clinics to save
                    this invoice.
                  </p>
                )}
                {reviewPositions.map((position, index) => (
                  <fieldset
                    key={index}
                    className="grid gap-2 rounded-lg border border-[#d4c7b4] p-3 sm:grid-cols-3"
                  >
                    <legend className="px-1 text-sm font-semibold">
                      Position {index + 1}
                    </legend>
                    <label className={`${labelClass} sm:col-span-2`}>
                      <RequiredLabel text="Description" />
                      <input
                        required
                        maxLength={500}
                        className={controlClass}
                        value={position.description}
                        onChange={(event) =>
                          updatePosition(
                            index,
                            "description",
                            event.target.value,
                          )
                        }
                      />
                    </label>
                    <label className={labelClass}>
                      <RequiredLabel text="Cat" />
                      <select
                        required
                        className={controlClass}
                        value={position.catId}
                        onChange={(event) =>
                          updatePosition(index, "catId", event.target.value)
                        }
                      >
                        <option value="">Select a cat</option>
                        {catOptions.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                            {cat.nameNumber > 1 ? ` #${cat.nameNumber}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(
                      [
                        [
                          "quantity",
                          "Quantity",
                          "0.001",
                          "0.001",
                          "999999999.999",
                        ],
                        [
                          "unitPrice",
                          "Unit price (€)",
                          "0.01",
                          "-9999999999.99",
                          "9999999999.99",
                        ],
                        [
                          "total",
                          "Line total (€)",
                          "0.01",
                          "-9999999999.99",
                          "9999999999.99",
                        ],
                      ] as const
                    ).map(([field, label, step, min, max]) => (
                      <label key={field} className={labelClass}>
                        <RequiredLabel text={label} />
                        <input
                          required
                          type="number"
                          step={step}
                          min={min}
                          max={max}
                          className={controlClass}
                          value={position[field]}
                          onChange={(event) =>
                            updatePosition(index, field, event.target.value)
                          }
                        />
                      </label>
                    ))}
                  </fieldset>
                ))}
                <button
                  disabled={!canSave || busy !== null}
                  className={buttonClass}
                >
                  {editing
                    ? "Save changes"
                    : busy === "saving"
                      ? "Importing…"
                      : "Import invoice"}
                </button>
                {editing && (
                  <button
                    type="button"
                    className="ml-3 underline"
                    onClick={() => {
                      setEditing(null);
                      setError("");
                    }}
                  >
                    Cancel editing
                  </button>
                )}
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {savedId && (
            <p role="status">
              Invoice imported.{" "}
              <a
                className="underline"
                href={`${invoiceUrl}/${encodeURIComponent(savedId)}/pdf`}
              >
                Download PDF
              </a>
            </p>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Imported invoices</h3>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={showDeleted}
                  onChange={(event) => setShowDeleted(event.target.checked)}
                />
                Show deleted invoices
              </label>
            </div>
            {visibleInvoices.length === 0 ? (
              <p>
                {showDeleted
                  ? "No invoices imported yet."
                  : "No active invoices."}
              </p>
            ) : (
              <ul className="divide-y divide-[#d4c7b4]">
                {visibleInvoices.map((invoice) => (
                  <li key={invoice.id} className="space-y-2 py-px">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 break-words">
                        {invoice.deleted ? (
                          <>
                            <span className="font-medium">
                              {invoice.fileName}
                            </span>
                            <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700">
                              Deleted
                            </span>
                          </>
                        ) : (
                          <a
                            className="font-medium underline"
                            href={`${invoiceUrl}/${encodeURIComponent(invoice.id)}/pdf`}
                            aria-label={`Download ${invoice.fileName}`}
                          >
                            {invoice.fileName}
                          </a>
                        )}
                        <span className="ml-2 text-sm text-gray-600">
                          {invoice.vetClinic.name} · {invoice.organization.name}
                        </span>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {invoice.deleted ? (
                          <button
                            type="button"
                            className="rounded-lg border border-[#d4c7b4] bg-white px-2 py-1 text-sm font-medium hover:bg-[#fff3e5] disabled:opacity-60"
                            aria-label={`Restore ${invoice.fileName}`}
                            disabled={invoiceActionsDisabled}
                            onClick={() => void restoreInvoice(invoice)}
                          >
                            Restore
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={iconButtonClass}
                              aria-label={`Edit ${invoice.fileName}`}
                              title={`Edit ${invoice.fileName}`}
                              disabled={invoiceActionsDisabled}
                              onClick={() => void beginEdit(invoice)}
                            >
                              <FontAwesomeIcon
                                icon={faPen}
                                aria-hidden="true"
                              />
                            </button>
                            <button
                              type="button"
                              className={`${iconButtonClass} text-red-700`}
                              aria-label={`Delete ${invoice.fileName}`}
                              title={`Delete ${invoice.fileName}`}
                              disabled={invoiceActionsDisabled}
                              onClick={() => {
                                setDeleting(invoice);
                                setNotice("");
                                setError("");
                              }}
                            >
                              <FontAwesomeIcon
                                icon={faTrash}
                                aria-hidden="true"
                              />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {deleting?.id === invoice.id && (
                      <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3">
                        <p>
                          Delete {invoice.fileName} and its cat transactions?
                        </p>
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={busy !== null}
                          onClick={() => void deleteInvoice(invoice)}
                        >
                          {busy === "deleting"
                            ? "Deleting…"
                            : "Confirm deletion"}
                        </button>
                        <button
                          type="button"
                          className="ml-3 underline"
                          disabled={busy !== null}
                          onClick={() => {
                            setDeleting(null);
                            setError("");
                          }}
                        >
                          Cancel deletion
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

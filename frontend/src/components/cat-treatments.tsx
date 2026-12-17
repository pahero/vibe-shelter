"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { faPen, faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { CatTreatment, catsApi, TreatmentInput } from "@/lib/api";
import { ApiErrorHandler } from "@/lib/utils";
import { CatProfileSectionHeader } from "@/components/cat-profile-section-header";
import { SelectWithChevron } from "@/components/select-with-chevron";

const today = () => new Date().toISOString().slice(0, 10);
const emptyTreatment = (): TreatmentInput => ({
  shortName: "",
  instructions: "",
  startDate: today(),
  endDate: null,
  dosesPerDay: 1,
});
const asDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
const formatDate = (value: string) =>
  asDate(value).toLocaleDateString("en-GB", { month: "short", day: "numeric" });

function datesBetween(start: string, end: string): string[] {
  const result: string[] = [];
  const cursor = asDate(start);
  const final = asDate(end);
  while (cursor <= final) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

function columnsFor(treatments: CatTreatment[]) {
  return treatments.flatMap((treatment) =>
    Array.from({ length: treatment.dosesPerDay }, (_, index) => ({
      treatment,
      doseNumber: index + 1,
      label:
        treatment.dosesPerDay === 2
          ? `${treatment.shortName} (${index === 0 ? "am" : "pm"})`
          : treatment.shortName,
    })),
  );
}

export function MedicationTable({
  treatments,
  startDate,
  endDate,
  onToggle,
  actionKey,
  readOnly = false,
}: {
  treatments: CatTreatment[];
  startDate: string;
  endDate: string;
  onToggle: (
    treatment: CatTreatment,
    date: string,
    doseNumber: number,
    checked: boolean,
  ) => Promise<void>;
  actionKey: string | null;
  readOnly?: boolean;
}) {
  const columns = columnsFor(treatments);
  const dates = datesBetween(startDate, endDate).reverse();
  if (columns.length === 0 || dates.length === 0) return null;
  return (
    <div className="mt-4 max-h-[34rem] overflow-auto rounded-xl border border-[#d4c7b4] bg-white/55">
      <table className="min-w-full text-left text-sm">
        <thead className="sticky top-0 z-20 text-[#6d6a66]">
          <tr>
            <th className="sticky left-0 bg-[#f7e6db] px-3 py-2 text-center font-mono text-xs uppercase">
              Date
            </th>
            {columns.map(({ treatment, doseNumber, label }, index) => (
              <th
                key={`${treatment.id}-${doseNumber}`}
                className={`px-3 py-2 text-center font-mono text-xs uppercase whitespace-nowrap ${index % 2 === 0 ? "bg-[#f7e6db]" : "bg-[#fff8ee]"}`}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#d4c7b4]">
          {dates.map((date) => (
            <tr key={date}>
              <td className="sticky left-0 bg-white px-3 py-2 font-medium whitespace-nowrap">
                {formatDate(date)}
              </td>
              {columns.map(({ treatment, doseNumber }, index) => {
                const enabled =
                  date >= treatment.startDate &&
                  (!treatment.endDate || date <= treatment.endDate);
                const checked = treatment.administrations.some(
                  (item) =>
                    item.date === date && item.doseNumber === doseNumber,
                );
                const key = `${treatment.id}-${date}-${doseNumber}`;
                return (
                  <td
                    key={key}
                    className={`px-3 py-2 align-middle ${index % 2 === 0 ? "bg-[#fff8ee]/70" : "bg-white/70"}`}
                  >
                    <div className="flex justify-center">
                      <input
                        aria-label={`${treatment.shortName} ${date} dose ${doseNumber}`}
                        type="checkbox"
                        checked={checked}
                        disabled={readOnly || !enabled || actionKey === key}
                        onChange={(event) => {
                          if (!readOnly && enabled && actionKey !== key)
                            void onToggle(
                              treatment,
                              date,
                              doseNumber,
                              event.target.checked,
                            );
                        }}
                        className="h-4 w-4 accent-[#31734b] disabled:cursor-not-allowed"
                      />
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CatTreatments({
  catId,
  onChanged,
  refreshVersion = 0,
  readOnly = false,
}: {
  catId: string;
  onChanged?: () => Promise<void>;
  refreshVersion?: number;
  readOnly?: boolean;
}) {
  const [treatments, setTreatments] = useState<CatTreatment[]>([]);
  const [form, setForm] = useState<TreatmentInput>(emptyTreatment);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = async () =>
    setTreatments(await catsApi.listTreatments(catId));
  useEffect(() => {
    let cancelled = false;
    catsApi
      .listTreatments(catId)
      .then((data) => {
        if (!cancelled) setTreatments(data);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(ApiErrorHandler.handle(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [catId, refreshVersion]);

  const currentTreatments = useMemo(
    () =>
      treatments.filter(
        (item) =>
          item.startDate <= today() &&
          (!item.endDate || item.endDate >= today()),
      ),
    [treatments],
  );
  const futureTreatments = useMemo(
    () =>
      treatments
        .filter((item) => item.startDate > today())
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [treatments],
  );
  const previousTreatments = useMemo(
    () =>
      treatments.filter(
        (item) => item.endDate !== null && item.endDate < today(),
      ),
    [treatments],
  );
  const currentStart = currentTreatments.length
    ? [today(), ...currentTreatments.map((item) => item.startDate)]
        .sort()
        .slice(0, 1)[0]
    : today();
  const currentTableStart = currentStart;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.shortName.trim() || !form.startDate) {
      setError("Enter a short name and start date.");
      return;
    }
    if (form.endDate && form.endDate < form.startDate) {
      setError("End date cannot be before start date.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        shortName: form.shortName.trim(),
        instructions: form.instructions?.trim() || null,
      };
      if (editingId) await catsApi.updateTreatment(editingId, payload);
      else await catsApi.createTreatment(catId, payload);
      await refresh();
      await onChanged?.();
      setForm(emptyTreatment());
      setEditingId(null);
      setIsFormOpen(false);
    } catch (reason) {
      setError(ApiErrorHandler.handle(reason));
    } finally {
      setSaving(false);
    }
  };
  const finishTreatment = async () => {
    if (!editingId) return;
    setSaving(true);
    setError(null);
    try {
      await catsApi.updateTreatment(editingId, { endDate: today() });
      await refresh();
      await onChanged?.();
      setForm(emptyTreatment());
      setEditingId(null);
      setIsFormOpen(false);
    } catch (reason) {
      setError(ApiErrorHandler.handle(reason));
    } finally {
      setSaving(false);
    }
  };
  const removeTreatment = async (treatmentId: string) => {
    setActionKey(treatmentId);
    setError(null);
    try {
      await catsApi.deleteTreatment(treatmentId);
      await refresh();
      await onChanged?.();
      if (editingId === treatmentId) {
        setEditingId(null);
        setForm(emptyTreatment());
        setIsFormOpen(false);
      }
    } catch (reason) {
      setError(ApiErrorHandler.handle(reason));
    } finally {
      setActionKey(null);
    }
  };
  const toggle = async (
    treatment: CatTreatment,
    date: string,
    doseNumber: number,
    checked: boolean,
  ) => {
    const key = `${treatment.id}-${date}-${doseNumber}`;
    setActionKey(key);
    setError(null);
    setTreatments((current) =>
      current.map((item) =>
        item.id !== treatment.id
          ? item
          : {
              ...item,
              administrations: checked
                ? [
                    ...item.administrations,
                    {
                      date,
                      doseNumber,
                      checkedBy: { id: "pending", fullName: null },
                    },
                  ]
                : item.administrations.filter(
                    (administration) =>
                      administration.date !== date ||
                      administration.doseNumber !== doseNumber,
                  ),
            },
      ),
    );
    try {
      await catsApi.setTreatmentAdministration(
        treatment.id,
        date,
        doseNumber,
        checked,
      );
      await refresh();
      await onChanged?.();
    } catch (reason) {
      try {
        await refresh();
      } catch {
        /* Preserve the optimistic state when refresh is also unavailable. */
      }
      setError(ApiErrorHandler.handle(reason));
    } finally {
      setActionKey(null);
    }
  };
  const edit = (treatment: CatTreatment) => {
    setEditingId(treatment.id);
    setForm({
      shortName: treatment.shortName,
      instructions: treatment.instructions ?? "",
      startDate: treatment.startDate,
      endDate: treatment.endDate,
      dosesPerDay: treatment.dosesPerDay,
    });
    setError(null);
    setIsFormOpen(true);
    setIsExpanded(true);
  };

  const formView = (
    <form
      onSubmit={submit}
      className="mt-2 grid min-w-0 gap-3 rounded-xl border border-[#d4c7b4] bg-white/50 p-4 md:grid-cols-2"
    >
      <label className="grid min-w-0 gap-1 text-sm font-medium">
        <span>
          Short name <span className="text-red-700">*</span>
        </span>
        <input
          aria-label="Treatment short name"
          value={form.shortName}
          onChange={(event) =>
            setForm({ ...form, shortName: event.target.value })
          }
          className="w-full min-w-0 rounded-lg border border-[#d4c7b4] bg-white px-3 py-2"
        />
      </label>
      <label
        htmlFor="treatment-doses-per-day"
        className="grid min-w-0 gap-1 text-sm font-medium"
      >
        <span>
          Doses per day <span className="text-red-700">*</span>
        </span>
        <SelectWithChevron
          id="treatment-doses-per-day"
          aria-label="Doses per day"
          value={form.dosesPerDay}
          onChange={(event) =>
            setForm({
              ...form,
              dosesPerDay: Number(event.target.value) as 1 | 2,
            })
          }
          className="w-full min-w-0 rounded-lg border border-[#d4c7b4] bg-white px-3 py-2"
        >
          <option value={1}>Once daily</option>
          <option value={2}>Twice daily (am and pm)</option>
        </SelectWithChevron>
      </label>
      <label className="grid min-w-0 gap-1 text-sm font-medium">
        <span>
          Start date <span className="text-red-700">*</span>
        </span>
        <input
          aria-label="Treatment start date"
          type="date"
          value={form.startDate}
          onChange={(event) =>
            setForm({ ...form, startDate: event.target.value })
          }
          className="w-full min-w-0 rounded-lg border border-[#d4c7b4] bg-white px-3 py-2"
        />
      </label>
      <label className="grid min-w-0 gap-1 text-sm font-medium">
        End date
        <input
          aria-label="Treatment end date"
          type="date"
          value={form.endDate ?? ""}
          onChange={(event) =>
            setForm({ ...form, endDate: event.target.value || null })
          }
          className="w-full min-w-0 rounded-lg border border-[#d4c7b4] bg-white px-3 py-2"
        />
      </label>
      <label className="grid min-w-0 gap-1 text-sm font-medium md:col-span-2">
        Detailed instructions
        <textarea
          aria-label="Treatment instructions"
          value={form.instructions ?? ""}
          onChange={(event) =>
            setForm({ ...form, instructions: event.target.value })
          }
          rows={2}
          className="w-full min-w-0 rounded-lg border border-[#d4c7b4] bg-white px-3 py-2"
        />
      </label>
      <div className="flex gap-2 md:col-span-2">
        <button
          disabled={saving}
          className="rounded-xl bg-[#d05a2c] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save"}
        </button>
        {editingId && (!form.endDate || form.endDate > today()) && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void finishTreatment()}
            className="rounded-xl border border-[#31734b] bg-[#31734b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Finish treatment
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setEditingId(null);
            setForm(emptyTreatment());
            setIsFormOpen(false);
          }}
          className="rounded-xl border border-[#d4c7b4] px-4 py-2 text-sm font-semibold"
        >
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <section className="md:col-span-2">
      <CatProfileSectionHeader
        title="Treatments"
        isExpanded={isExpanded}
        onToggle={() => {
          if (isExpanded) {
            setIsFormOpen(false);
            setEditingId(null);
            setForm(emptyTreatment());
          }
          setIsExpanded((current) => !current);
        }}
        onAdd={
          readOnly
            ? undefined
            : () => {
                setEditingId(null);
                setForm(emptyTreatment());
                setError(null);
                setIsFormOpen(true);
              }
        }
        addLabel="Add treatment"
      />
      {isExpanded && (
        <>
          {isFormOpen && !editingId && formView}
          {error && (
            <p className="mt-3 text-sm font-medium text-red-700">{error}</p>
          )}
          {loading && (
            <p className="mt-4 text-sm text-[#6d6a66]">Loading treatments...</p>
          )}
          {!loading && treatments.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-[#d4c7b4] p-4 text-sm text-[#6d6a66]">
              No treatments recorded yet.
            </p>
          )}
          {currentTreatments.length > 0 && (
            <div className="mt-0">
              <MedicationTable
                treatments={currentTreatments}
                startDate={currentTableStart}
                endDate={today()}
                onToggle={toggle}
                actionKey={actionKey}
                readOnly={readOnly}
              />
              <div className="mt-3 overflow-hidden rounded-xl border border-[#d4c7b4] bg-white/50">
                <div className="divide-y divide-[#d4c7b4]">
                  {currentTreatments.map((treatment) => (
                    <div
                      key={treatment.id}
                      className={
                        isFormOpen && editingId === treatment.id
                          ? ""
                          : "grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)_auto] items-center gap-x-4 px-3 py-px"
                      }
                    >
                      {isFormOpen && editingId === treatment.id ? (
                        formView
                      ) : (
                        <>
                          <span className="text-sm text-[#6d6a66]">
                            {formatDate(treatment.startDate)}
                            {treatment.endDate
                              ? ` - ${formatDate(treatment.endDate)}`
                              : ""}
                          </span>
                          <span className="min-w-0 truncate text-sm font-semibold text-gray-900">
                            {treatment.shortName}
                          </span>
                          {!readOnly && (
                            <span className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => edit(treatment)}
                                aria-label="Edit treatment"
                                title="Edit treatment"
                                className="rounded-lg p-2 text-amber-700 hover:bg-amber-100"
                              >
                                <FontAwesomeIcon icon={faPen} />
                              </button>
                              <button
                                type="button"
                                disabled={actionKey === treatment.id}
                                onClick={() =>
                                  void removeTreatment(treatment.id)
                                }
                                aria-label="Delete treatment"
                                title="Delete treatment"
                                className="rounded-lg p-2 text-red-700 hover:bg-red-100 disabled:opacity-50"
                              >
                                <FontAwesomeIcon icon={faTrash} />
                              </button>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {futureTreatments.length > 0 && (
            <div className="mt-3">
              <h3 className="text-base font-semibold text-gray-900">
                Future treatments
              </h3>
              <div className="mt-2 overflow-hidden rounded-xl border border-[#d4c7b4] bg-white/50">
                <div className="divide-y divide-[#d4c7b4]">
                  {futureTreatments.map((treatment) => (
                    <div
                      key={treatment.id}
                      className={
                        isFormOpen && editingId === treatment.id
                          ? ""
                          : "grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)_auto] items-center gap-x-4 px-3 py-px"
                      }
                    >
                      {isFormOpen && editingId === treatment.id ? (
                        formView
                      ) : (
                        <>
                          <span className="text-sm text-[#6d6a66]">
                            {formatDate(treatment.startDate)}
                            {treatment.endDate
                              ? ` - ${formatDate(treatment.endDate)}`
                              : ""}
                          </span>
                          <span className="min-w-0 truncate text-sm font-semibold text-gray-900">
                            {treatment.shortName}
                          </span>
                          {!readOnly && (
                            <span className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => edit(treatment)}
                                aria-label="Edit treatment"
                                title="Edit treatment"
                                className="rounded-lg p-2 text-amber-700 hover:bg-amber-100"
                              >
                                <FontAwesomeIcon icon={faPen} />
                              </button>
                              <button
                                type="button"
                                disabled={actionKey === treatment.id}
                                onClick={() =>
                                  void removeTreatment(treatment.id)
                                }
                                aria-label="Delete treatment"
                                title="Delete treatment"
                                className="rounded-lg p-2 text-red-700 hover:bg-red-100 disabled:opacity-50"
                              >
                                <FontAwesomeIcon icon={faTrash} />
                              </button>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {previousTreatments.length > 0 && (
            <div className="mt-6">
              <h3 className="text-base font-semibold text-gray-900">
                Previous treatments
              </h3>
              {previousTreatments.map((treatment) => {
                if (isFormOpen && editingId === treatment.id)
                  return <div key={treatment.id}>{formView}</div>;
                const overlapping = treatments.filter(
                  (item) =>
                    item.startDate <=
                      (treatment.endDate ?? treatment.startDate) &&
                    (!item.endDate || item.endDate >= treatment.startDate),
                );
                return (
                  <details
                    key={treatment.id}
                    className="mt-2 rounded-xl border border-[#d4c7b4] bg-white/50 p-3"
                  >
                    <summary className="grid cursor-pointer grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] items-center gap-x-4 text-sm">
                      <span className="text-[#6d6a66]">
                        {formatDate(treatment.startDate)} -{" "}
                        {treatment.endDate
                          ? formatDate(treatment.endDate)
                          : "ongoing"}
                      </span>
                      <span className="min-w-0 truncate font-semibold text-gray-900">
                        {treatment.shortName}
                      </span>
                    </summary>
                    {treatment.instructions && (
                      <p className="mt-2 text-sm text-[#6d6a66] whitespace-pre-wrap">
                        {treatment.instructions}
                      </p>
                    )}
                    <MedicationTable
                      treatments={overlapping}
                      startDate={treatment.startDate}
                      endDate={treatment.endDate ?? treatment.startDate}
                      onToggle={toggle}
                      actionKey={actionKey}
                      readOnly={readOnly}
                    />
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => edit(treatment)}
                        aria-label="Edit treatment"
                        title="Edit treatment"
                        className="mt-3 rounded-lg border border-[#d4c7b4] bg-white p-2 text-amber-700 hover:bg-amber-100"
                      >
                        <FontAwesomeIcon icon={faPen} />
                      </button>
                    )}
                  </details>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

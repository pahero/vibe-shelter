"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faClockRotateLeft,
  faPen,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import { AddNewButton } from "./add-new-button";
import { PaginationControls } from "./pagination-controls";
import { SelectWithChevron } from "./select-with-chevron";
import {
  directoryApi,
  usersApi,
  type Organization,
  type User,
  type VetClinic,
} from "@/lib/api";
import { ApiErrorHandler } from "@/lib/utils";

const buttonClass =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#d05a2c] px-4 text-sm font-semibold text-white hover:bg-[#b24a20] disabled:opacity-60";
const secondaryClass =
  "inline-flex min-h-10 items-center justify-center rounded-xl border border-[#d4c7b4] bg-white px-4 text-sm font-semibold hover:bg-[#fff8ee] disabled:opacity-60";
const inputClass =
  "rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm";
const addClass =
  "inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#b24a20] bg-[#d05a2c] text-white hover:bg-[#b24a20] disabled:opacity-60";
const pageSize = 20;

type OrganizationDraft = {
  id?: string;
  name: string;
  responsibleUserId: string;
};
type ClinicDraft = {
  id?: string;
  name: string;
  email: string;
  phone: string;
  address: string;
};
type Target = { kind: "organization" | "clinic"; id: string; name: string };

export function PartnerDirectoryClient() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [clinics, setClinics] = useState<VetClinic[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [organizationDraft, setOrganizationDraft] =
    useState<OrganizationDraft | null>(null);
  const [clinicDraft, setClinicDraft] = useState<ClinicDraft | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [deleted, setDeleted] = useState<Target | null>(null);
  const [restoreUserId, setRestoreUserId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [organizationPage, setOrganizationPage] = useState(1);
  const [clinicPage, setClinicPage] = useState(1);
  const [showDeletedOrganizations, setShowDeletedOrganizations] =
    useState(false);
  const [showDeletedClinics, setShowDeletedClinics] = useState(false);

  const load = useCallback(async () => {
    const [nextOrganizations, nextClinics, nextUsers] = await Promise.all([
      directoryApi.listOrganizations(true),
      directoryApi.listVetClinics(true),
      usersApi.listUsers(),
    ]);
    setOrganizations(nextOrganizations);
    setClinics(nextClinics);
    setUsers(nextUsers);
    setHasLoaded(true);
    setOrganizationPage((page) =>
      Math.min(
        page,
        Math.max(1, Math.ceil(nextOrganizations.length / pageSize)),
      ),
    );
    setClinicPage((page) =>
      Math.min(page, Math.max(1, Math.ceil(nextClinics.length / pageSize))),
    );
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await load();
    } catch (err) {
      setError(ApiErrorHandler.handle(err));
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function mutate(
    action: () => Promise<unknown>,
    success: string,
    afterSuccess: () => void,
  ) {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await action();
      afterSuccess();
      setMessage(success);
      try {
        await load();
      } catch {
        setError(
          "The change was saved, but the list could not be refreshed. Please retry loading.",
        );
      }
    } catch (err) {
      setError(ApiErrorHandler.handle(err));
    } finally {
      setSaving(false);
    }
  }

  function saveOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationDraft) return;
    const name = organizationDraft.name.trim();
    if (!name || !organizationDraft.responsibleUserId) {
      setError("Organization name and responsible user are required.");
      return;
    }
    void mutate(
      () =>
        directoryApi.saveOrganization(
          { name, responsibleUserId: organizationDraft.responsibleUserId },
          organizationDraft.id,
        ),
      organizationDraft.id ? "Organization updated." : "Organization added.",
      () => {
        setOrganizationDraft(null);
        setDeleted(null);
      },
    );
  }

  function saveClinic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clinicDraft) return;
    const name = clinicDraft.name.trim();
    if (!name) {
      setError("Vet clinic name is required.");
      return;
    }
    void mutate(
      () =>
        directoryApi.saveVetClinic(
          {
            name,
            email: clinicDraft.email.trim() || null,
            phone: clinicDraft.phone.trim() || null,
            address: clinicDraft.address.trim() || null,
          },
          clinicDraft.id,
        ),
      clinicDraft.id ? "Vet clinic updated." : "Vet clinic added.",
      () => {
        setClinicDraft(null);
        setDeleted(null);
      },
    );
  }

  function confirmDelete() {
    if (!target) return;
    void mutate(
      () =>
        target.kind === "organization"
          ? directoryApi.deleteOrganization(target.id)
          : directoryApi.deleteVetClinic(target.id),
      `${target.name} deleted.`,
      () => {
        setDeleted(target);
        setRestoreUserId("");
        setTarget(null);
        if (target.kind === "organization")
          setOrganizationDraft((draft) =>
            draft?.id === target.id ? null : draft,
          );
        else
          setClinicDraft((draft) => (draft?.id === target.id ? null : draft));
      },
    );
  }

  function restore(targetToRestore: Target, responsibleUserId?: string) {
    setDeleted(targetToRestore);
    void mutate(
      () =>
        targetToRestore.kind === "organization"
          ? directoryApi.restoreOrganization(
              targetToRestore.id,
              responsibleUserId,
            )
          : directoryApi.restoreVetClinic(targetToRestore.id),
      `${targetToRestore.name} restored.`,
      () => setDeleted(null),
    );
  }

  function undoDelete() {
    if (deleted) restore(deleted, restoreUserId || undefined);
  }

  const visibleOrganizations = organizations.filter(
    (organization) => showDeletedOrganizations || !organization.deletedAt,
  );
  const visibleClinics = clinics.filter(
    (clinic) => showDeletedClinics || !clinic.deletedAt,
  );
  const currentOrganizationPage = Math.min(
    organizationPage,
    Math.max(1, Math.ceil(visibleOrganizations.length / pageSize)),
  );
  const currentClinicPage = Math.min(
    clinicPage,
    Math.max(1, Math.ceil(visibleClinics.length / pageSize)),
  );

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold text-gray-900">
        Organizations and vet clinics
      </h1>
      {(message || deleted) && (
        <div
          role="status"
          className="rounded-lg border border-green-300 bg-green-50 p-3 text-sm text-green-800"
        >
          {message || `${deleted?.name} deleted.`}{" "}
          {deleted && (
            <button
              type="button"
              className="font-semibold underline"
              disabled={saving}
              onClick={undoDelete}
            >
              Undo delete
            </button>
          )}
          {deleted?.kind === "organization" && error && (
            <label className="mt-2 grid gap-1">
              <span>Replacement responsible user, if needed</span>
              <select
                className={inputClass}
                value={restoreUserId}
                onChange={(event) => setRestoreUserId(event.target.value)}
              >
                <option value="">Keep current responsible user</option>
                {users
                  .filter((user) => user.status === "active")
                  .map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.fullName || user.email}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}{" "}
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={saving}
            className="font-semibold underline"
          >
            Reload
          </button>
        </div>
      )}
      {loading ? (
        <p className="py-6 text-center text-sm text-[#6d6a66]">
          Loading organizations and vet clinics...
        </p>
      ) : hasLoaded ? (
        <>
          <section
            aria-labelledby="organizations-heading"
            className="space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="organizations-heading" className="text-xl font-semibold">
                Organizations
              </h2>
              <AddNewButton
                label="Add organization"
                className={addClass}
                disabled={saving}
                onClick={() => {
                  setError("");
                  setOrganizationDraft({ name: "", responsibleUserId: "" });
                }}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={showDeletedOrganizations}
                onChange={(event) => {
                  setShowDeletedOrganizations(event.target.checked);
                  setOrganizationPage(1);
                }}
              />
              Show deleted organizations
            </label>
            {organizationDraft && (
              <form
                aria-label={
                  organizationDraft.id
                    ? "Edit organization"
                    : "New organization"
                }
                onSubmit={saveOrganization}
                className="grid gap-3 rounded-xl border border-[#d4c7b4] bg-[#fff8ee]/70 p-3"
              >
                <label className="grid gap-1 text-sm font-medium">
                  <span>
                    Name <span className="text-red-700">*</span>
                  </span>
                  <input
                    className={inputClass}
                    required
                    value={organizationDraft.name}
                    onChange={(event) =>
                      setOrganizationDraft({
                        ...organizationDraft,
                        name: event.target.value,
                      })
                    }
                  />
                </label>
                <div className="grid gap-1 text-sm font-medium">
                  <label htmlFor="organization-responsible-user">
                    Responsible user <span className="text-red-700">*</span>
                  </label>
                  <SelectWithChevron
                    id="organization-responsible-user"
                    className={inputClass}
                    required
                    value={organizationDraft.responsibleUserId}
                    onChange={(event) =>
                      setOrganizationDraft({
                        ...organizationDraft,
                        responsibleUserId: event.target.value,
                      })
                    }
                  >
                    <option value="">Select a responsible user</option>
                    {users
                      .filter(
                        (user) =>
                          user.status === "active" ||
                          user.id === organizationDraft.responsibleUserId,
                      )
                      .map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.fullName || user.email}
                          {user.status !== "active" ? " (inactive)" : ""}
                        </option>
                      ))}
                    {organizationDraft.responsibleUserId &&
                      !users.some(
                        (user) =>
                          user.id === organizationDraft.responsibleUserId,
                      ) && (
                        <option value={organizationDraft.responsibleUserId}>
                          Unavailable user
                        </option>
                      )}
                  </SelectWithChevron>
                </div>
                <div className="flex gap-2">
                  <button className={buttonClass} disabled={saving}>
                    Save
                  </button>
                  <button
                    type="button"
                    className={secondaryClass}
                    disabled={saving}
                    onClick={() => setOrganizationDraft(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {visibleOrganizations.length === 0 && (
              <p className="text-sm text-[#6d6a66]">No organizations yet.</p>
            )}
            {visibleOrganizations
              .slice(
                (currentOrganizationPage - 1) * pageSize,
                currentOrganizationPage * pageSize,
              )
              .map((organization) => (
                <article
                  key={organization.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#d4c7b4] bg-white/75 p-3"
                >
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold">
                      {organization.name}
                    </h3>
                    {organization.deletedAt && (
                      <p className="text-sm font-semibold text-red-700">
                        Deleted
                      </p>
                    )}
                    <p className="mt-1 text-sm text-gray-600">
                      Responsible user:{" "}
                      {organization.responsibleUser.fullName ||
                        organization.responsibleUser.email}
                      {organization.responsibleUser.status !== "ACTIVE" ||
                      organization.responsibleUser.deletedAt
                        ? " (unavailable)"
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {organization.deletedAt ? (
                      <button
                        type="button"
                        aria-label={`Restore organization ${organization.name}`}
                        title={`Restore organization ${organization.name}`}
                        disabled={saving}
                        onClick={() => {
                          setRestoreUserId("");
                          restore({
                            kind: "organization",
                            id: organization.id,
                            name: organization.name,
                          });
                        }}
                        className="rounded-lg p-2 text-[#b24a20] hover:bg-orange-50"
                      >
                        <FontAwesomeIcon
                          icon={faClockRotateLeft}
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label={`Edit organization ${organization.name}`}
                          title={`Edit organization ${organization.name}`}
                          disabled={saving}
                          onClick={() => {
                            setError("");
                            setOrganizationDraft({
                              id: organization.id,
                              name: organization.name,
                              responsibleUserId: organization.responsibleUserId,
                            });
                          }}
                          className="rounded-lg p-2 text-amber-700 hover:bg-amber-50"
                        >
                          <FontAwesomeIcon icon={faPen} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete organization ${organization.name}`}
                          title={`Delete organization ${organization.name}`}
                          disabled={saving}
                          onClick={() =>
                            setTarget({
                              kind: "organization",
                              id: organization.id,
                              name: organization.name,
                            })
                          }
                          className="rounded-lg p-2 text-red-700 hover:bg-red-50"
                        >
                          <FontAwesomeIcon icon={faTrash} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            <PaginationControls
              page={currentOrganizationPage}
              pageSize={pageSize}
              totalItems={visibleOrganizations.length}
              onPageChange={setOrganizationPage}
            />
          </section>

          <section aria-labelledby="vet-clinics-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="vet-clinics-heading" className="text-xl font-semibold">
                Vet clinics
              </h2>
              <AddNewButton
                label="Add vet clinic"
                className={addClass}
                disabled={saving}
                onClick={() => {
                  setError("");
                  setClinicDraft({
                    name: "",
                    email: "",
                    phone: "",
                    address: "",
                  });
                }}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={showDeletedClinics}
                onChange={(event) => {
                  setShowDeletedClinics(event.target.checked);
                  setClinicPage(1);
                }}
              />
              Show deleted vet clinics
            </label>
            {clinicDraft && (
              <form
                aria-label={
                  clinicDraft.id ? "Edit vet clinic" : "New vet clinic"
                }
                onSubmit={saveClinic}
                className="grid gap-3 rounded-xl border border-[#d4c7b4] bg-[#fff8ee]/70 p-3"
              >
                <label className="grid gap-1 text-sm font-medium">
                  <span>
                    Name <span className="text-red-700">*</span>
                  </span>
                  <input
                    className={inputClass}
                    required
                    value={clinicDraft.name}
                    onChange={(event) =>
                      setClinicDraft({
                        ...clinicDraft,
                        name: event.target.value,
                      })
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Email
                  <input
                    className={inputClass}
                    type="email"
                    value={clinicDraft.email}
                    onChange={(event) =>
                      setClinicDraft({
                        ...clinicDraft,
                        email: event.target.value,
                      })
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Phone number
                  <input
                    className={inputClass}
                    type="tel"
                    value={clinicDraft.phone}
                    onChange={(event) =>
                      setClinicDraft({
                        ...clinicDraft,
                        phone: event.target.value,
                      })
                    }
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Address
                  <textarea
                    className={inputClass}
                    value={clinicDraft.address}
                    onChange={(event) =>
                      setClinicDraft({
                        ...clinicDraft,
                        address: event.target.value,
                      })
                    }
                  />
                </label>
                <div className="flex gap-2">
                  <button className={buttonClass} disabled={saving}>
                    Save
                  </button>
                  <button
                    type="button"
                    className={secondaryClass}
                    disabled={saving}
                    onClick={() => setClinicDraft(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {visibleClinics.length === 0 && (
              <p className="text-sm text-[#6d6a66]">No vet clinics yet.</p>
            )}
            {visibleClinics
              .slice(
                (currentClinicPage - 1) * pageSize,
                currentClinicPage * pageSize,
              )
              .map((clinic) => (
                <article
                  key={clinic.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#d4c7b4] bg-white/75 p-3"
                >
                  <div className="min-w-0 break-words">
                    <h3 className="font-semibold">{clinic.name}</h3>
                    {clinic.deletedAt && (
                      <p className="text-sm font-semibold text-red-700">
                        Deleted
                      </p>
                    )}
                    {clinic.email && (
                      <p className="mt-1 text-sm text-gray-600">
                        {clinic.email}
                      </p>
                    )}
                    {clinic.phone && (
                      <p className="text-sm text-gray-600">{clinic.phone}</p>
                    )}
                    {clinic.address && (
                      <p className="whitespace-pre-line text-sm text-gray-600">
                        {clinic.address}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {clinic.deletedAt ? (
                      <button
                        type="button"
                        aria-label={`Restore vet clinic ${clinic.name}`}
                        title={`Restore vet clinic ${clinic.name}`}
                        disabled={saving}
                        onClick={() =>
                          restore({
                            kind: "clinic",
                            id: clinic.id,
                            name: clinic.name,
                          })
                        }
                        className="rounded-lg p-2 text-[#b24a20] hover:bg-orange-50"
                      >
                        <FontAwesomeIcon
                          icon={faClockRotateLeft}
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label={`Edit vet clinic ${clinic.name}`}
                          title={`Edit vet clinic ${clinic.name}`}
                          disabled={saving}
                          onClick={() => {
                            setError("");
                            setClinicDraft({
                              id: clinic.id,
                              name: clinic.name,
                              email: clinic.email ?? "",
                              phone: clinic.phone ?? "",
                              address: clinic.address ?? "",
                            });
                          }}
                          className="rounded-lg p-2 text-amber-700 hover:bg-amber-50"
                        >
                          <FontAwesomeIcon icon={faPen} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete vet clinic ${clinic.name}`}
                          title={`Delete vet clinic ${clinic.name}`}
                          disabled={saving}
                          onClick={() =>
                            setTarget({
                              kind: "clinic",
                              id: clinic.id,
                              name: clinic.name,
                            })
                          }
                          className="rounded-lg p-2 text-red-700 hover:bg-red-50"
                        >
                          <FontAwesomeIcon icon={faTrash} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            <PaginationControls
              page={currentClinicPage}
              pageSize={pageSize}
              totalItems={visibleClinics.length}
              onPageChange={setClinicPage}
            />
          </section>
        </>
      ) : null}
      {target && (
        <div
          role="region"
          aria-live="polite"
          aria-labelledby="delete-partner-title"
          aria-describedby="delete-partner-description"
          className="fixed bottom-24 left-1/2 z-50 w-full max-w-sm -translate-x-1/2 px-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <h2 id="delete-partner-title" className="text-lg font-semibold">
              Delete {target.name}?
            </h2>
            <p
              id="delete-partner-description"
              className="mt-2 text-sm text-gray-600"
            >
              This removes it from the list.
            </p>
            {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={saving}
                onClick={confirmDelete}
              >
                Delete
              </button>
              <button
                type="button"
                className={secondaryClass}
                disabled={saving}
                onClick={() => setTarget(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

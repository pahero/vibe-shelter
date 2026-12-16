"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { CatCard } from "@/components/cat-card";
import { CatColorDatalist } from "@/components/cat-color-options";
import { ContextMenu } from "@/components/context-menu";
import { SelectWithChevron } from "@/components/select-with-chevron";
import { LocationOptionsList } from "@/components/location-options-list";
import {
  getDefaultLocationId,
  sortLocationsForDisplay,
} from "@/lib/location-sort";
import { ApiErrorHandler } from "@/lib/utils";
import {
  CatCard as CatCardType,
  CatSex,
  CatTag,
  CreateCatDto,
  IntakeSource,
  INTAKE_SOURCE_LABELS,
  Location,
  CatArchivingReason,
  SterilizationStatus,
  catsApi,
  locationsApi,
} from "@/lib/api";

const CATS_PER_PAGE = 6;

function emptyCatForm(locationId = "") {
  return {
    name: "",
    sex: "UNKNOWN" as CatSex,
    color: "",
    estimatedBirthDate: "",
    intakeDate: "",
    microchipNumber: "",
    intakeDetails: "",
    intakeSource: "" as IntakeSource | "",
    sterilizationStatus: "UNKNOWN" as SterilizationStatus,
    currentLocationId: locationId,
  };
}

export function HomeCatsList({ readOnly = false }: { readOnly?: boolean }) {
  const [cats, setCats] = useState<CatCardType[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [intakeSourceFilter, setIntakeSourceFilter] = useState<
    IntakeSource | ""
  >("");
  const [searchArchived, setSearchArchived] = useState(false);
  const [archivingReasonFilter, setArchivingReasonFilter] = useState("");
  const [archivedYearFilter, setArchivedYearFilter] = useState("");
  const [ageGroupFilter, setAgeGroupFilter] = useState<"" | "KITTEN" | "ADULT">(
    "",
  );
  const [archivingReasons, setArchivingReasons] = useState<
    CatArchivingReason[]
  >([]);
  const [minimumArchivingYear, setMinimumArchivingYear] = useState<
    number | null
  >(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [tags, setTags] = useState<CatTag[]>([]);
  const [isLocationFilterOpen, setIsLocationFilterOpen] = useState(false);
  const [isTagFilterOpen, setIsTagFilterOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isLoadingLocations, setIsLoadingLocations] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState(() => emptyCatForm());
  const [refreshKey, setRefreshKey] = useState(0);
  const [hasRestoredListState, setHasRestoredListState] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const loadedRef = useRef<{ key: string; cats: CatCardType[] }>({
    key: "",
    cats: [],
  });

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const saved = sessionStorage.getItem("cat-list-pages");
    sessionStorage.removeItem("cat-list-pages");
    if (saved) {
      try {
        const state = JSON.parse(saved) as { query: string; pages: number };
        if (
          state.query === window.location.search &&
          Number.isSafeInteger(state.pages)
        )
          setCurrentPage(Math.max(1, state.pages));
        else sessionStorage.removeItem("cat-list-scroll");
      } catch {
        sessionStorage.removeItem("cat-list-scroll");
      }
    } else {
      sessionStorage.removeItem("cat-list-scroll");
    }
    setSearch(params.get("search") ?? "");
    setLocationFilter(params.get("location") ?? "");
    setTagFilter(params.get("tag") ?? "");
    setIntakeSourceFilter(
      (params.get("intakeSource") as IntakeSource | null) ?? "",
    );
    const ageGroup = params.get("ageGroup");
    setAgeGroupFilter(
      ageGroup === "KITTEN" || ageGroup === "ADULT" ? ageGroup : "",
    );
    setSearchArchived(params.get("archived") === "true");
    if (params.get("archived") === "true") {
      setArchivingReasonFilter(params.get("archivingReasonId") ?? "");
      setArchivedYearFilter(params.get("archivedYear") ?? "");
    }
    setHasRestoredListState(true);
  }, []);

  useEffect(() => {
    if (!hasRestoredListState) return;
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (locationFilter) params.set("location", locationFilter);
    if (tagFilter) params.set("tag", tagFilter);
    if (intakeSourceFilter) params.set("intakeSource", intakeSourceFilter);
    if (ageGroupFilter) params.set("ageGroup", ageGroupFilter);
    if (searchArchived) params.set("archived", "true");
    if (searchArchived && archivingReasonFilter)
      params.set("archivingReasonId", archivingReasonFilter);
    if (searchArchived && archivedYearFilter)
      params.set("archivedYear", archivedYearFilter);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      query ? `/?${query}` : "/",
    );
  }, [
    search,
    locationFilter,
    tagFilter,
    intakeSourceFilter,
    ageGroupFilter,
    searchArchived,
    archivingReasonFilter,
    archivedYearFilter,
    hasRestoredListState,
  ]);

  useEffect(() => {
    if (isLoading || error || needsSignIn || !hasRestoredListState) return;
    const savedScroll = sessionStorage.getItem("cat-list-scroll");
    if (savedScroll !== null) {
      sessionStorage.removeItem("cat-list-scroll");
      requestAnimationFrame(() =>
        requestAnimationFrame(() => window.scrollTo(0, Number(savedScroll))),
      );
    }
  }, [cats, isLoading, error, needsSignIn, hasRestoredListState]);

  useEffect(() => {
    let cancelled = false;

    async function fetchLocations() {
      setIsLoadingLocations(true);
      setLocationError(null);

      try {
        const pageSize = 100;
        let skip = 0;
        let locations: Location[] = [];
        let total = 0;
        do {
          const response = await locationsApi.listLocations({
            limit: pageSize,
            skip,
          });
          locations = [...locations, ...response.data];
          total = response.total;
          skip += response.data.length;
        } while (skip < total);

        if (!cancelled) {
          setLocations(locations);
          setCreateForm((prev) => ({
            ...prev,
            currentLocationId: locations.some(
              (location) =>
                location.status === "ACTIVE" &&
                location.id === prev.currentLocationId,
            )
              ? prev.currentLocationId
              : getDefaultLocationId(locations),
          }));
        }
      } catch (err) {
        if (!cancelled) {
          setLocationError(ApiErrorHandler.handle(err));
          setLocations([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingLocations(false);
        }
      }
    }

    fetchLocations();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    Promise.all([
      catsApi.listArchivingReasons(),
      catsApi.getMinimumArchivingYear(),
    ])
      .then(([reasons, year]) => {
        setArchivingReasons(reasons);
        setMinimumArchivingYear(year);
      })
      .catch(() => {
        setArchivingReasons([]);
        setMinimumArchivingYear(null);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function fetchTags() {
      setTagError(null);
      try {
        const data = await catsApi.listTags();
        if (!cancelled) {
          setTags(data);
        }
      } catch (err) {
        if (!cancelled) {
          setTagError(ApiErrorHandler.handle(err));
          setTags([]);
        }
      }
    }

    fetchTags();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hasRestoredListState) return;
    let cancelled = false;

    async function fetchCats() {
      setIsLoading(true);
      setError(null);
      setNeedsSignIn(false);

      try {
        const filters = {
          locationId: locationFilter || undefined,
          archived: searchArchived,
          archivingReasonId: searchArchived
            ? archivingReasonFilter || undefined
            : undefined,
          archivedYear:
            searchArchived && archivedYearFilter
              ? Number(archivedYearFilter)
              : undefined,
          search: search.trim() || undefined,
          tagId: tagFilter || undefined,
          intakeSource: intakeSourceFilter || undefined,
          ageGroup: ageGroupFilter || undefined,
        };
        const key = JSON.stringify([filters, refreshKey]);
        let items = loadedRef.current.key === key ? loadedRef.current.cats : [];
        if (loadedRef.current.key !== key) {
          loadedRef.current = { key, cats: [] };
          setCats([]);
          setTotal(0);
          setHasMore(true);
        }
        let totalCount = 0;
        do {
          const response = await catsApi.listCats({
            ...filters,
            skip: items.length,
            limit: CATS_PER_PAGE,
          });
          if (cancelled) return;
          items = [...items, ...response.data];
          totalCount = response.total;
          loadedRef.current = { key, cats: items };
          setCats(items);
          setTotal(totalCount);
          setHasMore(response.data.length > 0 && items.length < totalCount);
          if (response.data.length === 0) break;
        } while (
          items.length < currentPage * CATS_PER_PAGE &&
          items.length < totalCount
        );
      } catch (err) {
        if (!cancelled) {
          const statusCode =
            err && typeof err === "object" && "statusCode" in err
              ? (err.statusCode as number)
              : null;
          if (statusCode === 401 || statusCode === 403) {
            setNeedsSignIn(true);
          } else {
            setError(ApiErrorHandler.handle(err));
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    fetchCats();

    return () => {
      cancelled = true;
    };
  }, [
    currentPage,
    hasRestoredListState,
    retryKey,
    locationFilter,
    refreshKey,
    search,
    searchArchived,
    archivingReasonFilter,
    archivedYearFilter,
    tagFilter,
    intakeSourceFilter,
    ageGroupFilter,
  ]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (
      !sentinel ||
      isLoading ||
      error ||
      needsSignIn ||
      !hasMore ||
      cats.length >= total
    )
      return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setCurrentPage((page) => page + 1);
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [cats.length, total, isLoading, error, needsSignIn, hasMore]);

  const handleCreateCat = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setCreateSuccess(null);

    const name = createForm.name.trim();
    if (!name) {
      setError("Cat name is required.");
      return;
    }
    if (
      !locations.some(
        (location) =>
          location.id === createForm.currentLocationId &&
          location.status === "ACTIVE",
      )
    ) {
      setError("Choose an active location for this cat.");
      return;
    }

    const payload: CreateCatDto = {
      name,
      sex: createForm.sex,
      color: createForm.color.trim() || null,
      estimatedBirthDate: createForm.estimatedBirthDate || null,
      intakeDate: createForm.intakeDate || null,
      intakeDetails: createForm.intakeDetails.trim() || null,
      intakeSource: createForm.intakeSource || null,
      microchipNumber: createForm.microchipNumber.trim() || null,
      sterilizationStatus: createForm.sterilizationStatus,
      currentLocationId: createForm.currentLocationId || null,
    };

    setIsCreating(true);
    try {
      const created = await catsApi.createCat(payload);
      setCreateForm(emptyCatForm(getDefaultLocationId(locations)));
      setShowCreateForm(false);
      setCreateSuccess(`${created.name} was added.`);
      setCurrentPage(1);
      setRefreshKey((value) => value + 1);
    } catch (err) {
      setError(ApiErrorHandler.handle(err));
    } finally {
      setIsCreating(false);
    }
  };

  const rootLocations = sortLocationsForDisplay(
    locations.filter((location) => !location.parentId),
  );
  const sublocationsByParentId = new Map<string, Location[]>();
  for (const location of sortLocationsForDisplay(locations)) {
    if (!location.parentId) continue;
    const sublocations = sublocationsByParentId.get(location.parentId) ?? [];
    sublocations.push(location);
    sublocationsByParentId.set(location.parentId, sublocations);
  }
  const locationFilterLabel =
    locations.find((location) => location.id === locationFilter)?.name ??
    "All locations";
  const tagFilterLabel =
    tags.find((tag) => tag.id === tagFilter)?.name ?? "All tags";
  const hasActiveFilters =
    search !== "" ||
    locationFilter !== "" ||
    tagFilter !== "" ||
    intakeSourceFilter !== "" ||
    ageGroupFilter !== "" ||
    searchArchived;
  const hasAnyActiveFilters =
    hasActiveFilters ||
    (searchArchived &&
      (archivingReasonFilter !== "" || archivedYearFilter !== ""));

  return (
    <section className="w-full animate-rise [animation-delay:160ms]">
      <div className="flex items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#d4c7b4] bg-white/70 px-3 py-2 text-[#6d6a66] focus-within:ring-2 focus-within:ring-[#d05a2c]">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path strokeLinecap="round" d="m16 16 4.5 4.5" />
          </svg>
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search cats"
            aria-label="Search cats"
            className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-[#8b8883]"
          />
        </label>
        <button
          type="button"
          aria-label="Filters"
          title="Filters"
          aria-expanded={isFiltersOpen}
          aria-controls="home-cat-filters"
          onClick={() => setIsFiltersOpen((open) => !open)}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-[#d4c7b4] bg-white/70 px-3 text-sm font-semibold text-[#333832] transition hover:bg-white"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M4 6h16M7 12h10m-7 6h4"
            />
          </svg>
          <span className="hidden sm:inline">Filter</span>
        </button>
        {!readOnly && (
          <button
            type="button"
            aria-label={showCreateForm ? "Close add cat form" : "Add cat"}
            title={showCreateForm ? "Close add cat form" : "Add cat"}
            aria-expanded={showCreateForm}
            onClick={() => {
              setShowCreateForm((isOpen) => !isOpen);
              setCreateSuccess(null);
              setError(null);
            }}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#d4c7b4] bg-white/70 text-[#333832] transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d05a2c]"
          >
            {showCreateForm ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
            )}
          </button>
        )}
      </div>

      {createSuccess && (
        <p className="mt-4 rounded-lg border border-green-300 bg-green-50 p-3 text-sm font-medium text-green-800">
          {createSuccess}
        </p>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreateCat}
          className="mt-5 rounded-2xl border border-[#d4c7b4] bg-white/60 p-4"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <label
              htmlFor="new-cat-name"
              className="grid gap-1 text-sm font-medium text-gray-800"
            >
              Name *
              <input
                id="new-cat-name"
                value={createForm.name}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    name: event.target.value,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
                placeholder="Mila"
              />
            </label>
            <label
              htmlFor="new-cat-current-location"
              className="grid gap-1 text-sm font-medium text-gray-800"
            >
              <span>
                Current location <span className="text-red-600">*</span>
              </span>
              <SelectWithChevron
                id="new-cat-current-location"
                value={createForm.currentLocationId}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    currentLocationId: event.target.value,
                  }))
                }
                disabled={isLoadingLocations || locations.length === 0}
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {locations.length === 0 && (
                  <option value="">No active locations</option>
                )}
                {rootLocations
                  .flatMap((location) => [
                    ...(location.status === "ACTIVE"
                      ? [
                          <option key={location.id} value={location.id}>
                            {location.name}
                          </option>,
                        ]
                      : []),
                    ...(sublocationsByParentId.get(location.id) ?? []).map(
                      (sublocation) =>
                        sublocation.status === "ACTIVE" && (
                          <option key={sublocation.id} value={sublocation.id}>
                            {`  - ${sublocation.name}`}
                          </option>
                        ),
                    ),
                  ])
                  .filter(Boolean)}
              </SelectWithChevron>
            </label>
            <label
              htmlFor="new-cat-sex"
              className="grid gap-1 text-sm font-medium text-gray-800"
            >
              Sex *
              <SelectWithChevron
                id="new-cat-sex"
                value={createForm.sex}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    sex: event.target.value as CatSex,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              >
                <option value="UNKNOWN">Unknown</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
              </SelectWithChevron>
            </label>
            <label
              htmlFor="new-cat-sterilization-status"
              className="grid gap-1 text-sm font-medium text-gray-800"
            >
              Neutering status *
              <SelectWithChevron
                id="new-cat-sterilization-status"
                value={createForm.sterilizationStatus}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    sterilizationStatus: event.target
                      .value as SterilizationStatus,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              >
                <option value="UNKNOWN">Unknown</option>
                <option value="STERILIZED">Neutered</option>
                <option value="NOT_STERILIZED">Not neutered</option>
              </SelectWithChevron>
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Color
              <input
                value={createForm.color}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    color: event.target.value,
                  }))
                }
                list="cat-color-options"
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
                placeholder="Black-white"
              />
              <CatColorDatalist />
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Birth date
              <input
                type="date"
                value={createForm.estimatedBirthDate}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    estimatedBirthDate: event.target.value,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Intake date
              <input
                type="date"
                value={createForm.intakeDate}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    intakeDate: event.target.value,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Microchip number
              <input
                value={createForm.microchipNumber}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    microchipNumber: event.target.value,
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              />
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Intake source
              <SelectWithChevron
                value={createForm.intakeSource}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    intakeSource: event.target.value as IntakeSource | "",
                  }))
                }
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
              >
                <option value="">Not set</option>
                {Object.entries(INTAKE_SOURCE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectWithChevron>
            </label>
            <label className="grid gap-1 text-sm font-medium text-gray-800 md:col-span-2">
              Comment
              <textarea
                value={createForm.intakeDetails}
                onChange={(event) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    intakeDetails: event.target.value,
                  }))
                }
                className="min-h-24 resize-y rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
                placeholder="Found near clinic"
              />
            </label>
          </div>
          <div className="mt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-xl border border-[#d4c7b4] bg-white px-5 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              disabled={
                isCreating || isLoadingLocations || locations.length === 0
              }
              className="rounded-xl border border-[#b24a20] bg-[#d05a2c] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#b24a20] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCreating ? "Adding..." : "Add cat"}
            </button>
          </div>
        </form>
      )}

      {isFiltersOpen && (
        <div
          id="home-cat-filters"
          className="mt-3 grid gap-3 rounded-xl border border-[#d4c7b4] bg-white/60 p-3 md:grid-cols-[repeat(3,minmax(180px,260px))_auto] md:items-end"
        >
          <div className="grid gap-1 text-sm font-medium text-gray-800">
            <span id="home-location-filter-label">Location</span>
            <ContextMenu
              open={isLocationFilterOpen}
              onOpenChange={setIsLocationFilterOpen}
              menuLabel="Location"
              role="listbox"
              className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-xl border border-[#d4c7b4] bg-white py-1 text-sm shadow-lg"
              trigger={
                <button
                  type="button"
                  aria-labelledby="home-location-filter-label"
                  aria-haspopup="listbox"
                  aria-expanded={isLocationFilterOpen}
                  disabled={isLoadingLocations || locations.length === 0}
                  onClick={() => setIsLocationFilterOpen((isOpen) => !isOpen)}
                  className="flex w-full items-center justify-between rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span>
                    {isLoadingLocations
                      ? "Loading locations..."
                      : locationFilterLabel}
                  </span>
                  <FontAwesomeIcon
                    icon={faChevronDown}
                    className="text-[#6d6a66]"
                    aria-hidden="true"
                  />
                </button>
              }
            >
              <LocationOptionsList
                locations={locations}
                value={locationFilter}
                includeAllOption
                onSelect={(id) => {
                  setLocationFilter(id);
                  setCurrentPage(1);
                  setIsLocationFilterOpen(false);
                }}
              />
            </ContextMenu>
          </div>

          <div className="grid gap-1 text-sm font-medium text-gray-800">
            <span id="home-tag-filter-label">Tag</span>
            <ContextMenu
              open={isTagFilterOpen}
              onOpenChange={setIsTagFilterOpen}
              menuLabel="Tag"
              role="listbox"
              className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-xl border border-[#d4c7b4] bg-white py-1 text-sm shadow-lg"
              trigger={
                <button
                  type="button"
                  aria-labelledby="home-tag-filter-label"
                  aria-haspopup="listbox"
                  aria-expanded={isTagFilterOpen}
                  onClick={() => setIsTagFilterOpen((isOpen) => !isOpen)}
                  className="flex w-full items-center justify-between rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
                >
                  <span>{tagFilterLabel}</span>
                  <FontAwesomeIcon
                    icon={faChevronDown}
                    className="text-[#6d6a66]"
                    aria-hidden="true"
                  />
                </button>
              }
            >
              <button
                type="button"
                role="option"
                aria-selected={tagFilter === ""}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setTagFilter("");
                  setCurrentPage(1);
                  setIsTagFilterOpen(false);
                }}
                className={`block w-full px-3 py-2 text-left transition hover:bg-[#fff0e8] ${
                  tagFilter === ""
                    ? "bg-[#d05a2c] text-white hover:bg-[#d05a2c]"
                    : "text-gray-900"
                }`}
              >
                All tags
              </button>
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  role="option"
                  aria-selected={tagFilter === tag.id}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setTagFilter(tag.id);
                    setCurrentPage(1);
                    setIsTagFilterOpen(false);
                  }}
                  className={`block w-full px-3 py-2 text-left transition hover:bg-[#fff0e8] ${
                    tagFilter === tag.id
                      ? "bg-[#d05a2c] text-white hover:bg-[#d05a2c]"
                      : "text-gray-900"
                  }`}
                >
                  {tag.name}
                </button>
              ))}
            </ContextMenu>
          </div>

          <label
            htmlFor="home-intake-source-filter"
            className="grid gap-1 text-sm font-medium text-gray-800"
          >
            Intake source
            <SelectWithChevron
              id="home-intake-source-filter"
              value={intakeSourceFilter}
              onChange={(event) => {
                setIntakeSourceFilter(event.target.value as IntakeSource | "");
                setCurrentPage(1);
              }}
              className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#d05a2c]"
            >
              <option value="">All intake sources</option>
              {Object.entries(INTAKE_SOURCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectWithChevron>
          </label>

          <label
            htmlFor="home-age-filter"
            className="grid gap-1 text-sm font-medium text-gray-800"
          >
            Age
            <SelectWithChevron
              id="home-age-filter"
              value={ageGroupFilter}
              onChange={(event) => {
                const value = event.target.value;
                setAgeGroupFilter(
                  value === "KITTEN" || value === "ADULT" ? value : "",
                );
                setCurrentPage(1);
              }}
              className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm"
            >
              <option value="">All ages</option>
              <option value="KITTEN">Kitten (under 1 year)</option>
              <option value="ADULT">Adult (1 year or older)</option>
            </SelectWithChevron>
          </label>

          {searchArchived && (
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Archiving reason
              <SelectWithChevron
                value={archivingReasonFilter}
                onChange={(event) => {
                  setArchivingReasonFilter(event.target.value);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm"
              >
                <option value="">All archiving reasons</option>
                {archivingReasons.map((reason) => (
                  <option key={reason.id} value={reason.id}>
                    {reason.name}
                  </option>
                ))}
              </SelectWithChevron>
            </label>
          )}
          {searchArchived && (
            <label className="grid gap-1 text-sm font-medium text-gray-800">
              Archiving year
              <SelectWithChevron
                value={archivedYearFilter}
                onChange={(event) => {
                  setArchivedYearFilter(event.target.value);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-[#d4c7b4] bg-white px-3 py-2 text-sm"
              >
                <option value="">All years</option>
                {minimumArchivingYear !== null &&
                  Array.from(
                    {
                      length: Math.max(
                        0,
                        new Date().getFullYear() - minimumArchivingYear + 1,
                      ),
                    },
                    (_, index) => new Date().getFullYear() - index,
                  ).map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
              </SelectWithChevron>
            </label>
          )}

          <div className="flex items-center justify-between gap-3 self-end pb-2">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
              <input
                type="checkbox"
                checked={searchArchived}
                onChange={(event) => {
                  setSearchArchived(event.target.checked);
                  if (!event.target.checked) {
                    setArchivingReasonFilter("");
                    setArchivedYearFilter("");
                  }
                  setCurrentPage(1);
                }}
                className="h-4 w-4 rounded border-[#d4c7b4] text-[#d05a2c] focus:ring-[#d05a2c]"
              />
              Search archived
            </label>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setLocationFilter("");
                setTagFilter("");
                setIntakeSourceFilter("");
                setAgeGroupFilter("");
                setSearchArchived(false);
                setArchivingReasonFilter("");
                setArchivedYearFilter("");
                setCurrentPage(1);
                setIsLocationFilterOpen(false);
                setIsTagFilterOpen(false);
              }}
              disabled={!hasAnyActiveFilters}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-[#b24a20] transition hover:bg-[#fff0e8] disabled:cursor-not-allowed disabled:text-gray-400 disabled:hover:bg-transparent"
            >
              Clear filters
            </button>
          </div>
        </div>
      )}

      {locationError && (
        <p className="mt-2 text-sm text-red-700">
          Locations could not be loaded: {locationError}
        </p>
      )}
      {tagError && (
        <p className="mt-2 text-sm text-red-700">
          Tags could not be loaded: {tagError}
        </p>
      )}

      {isLoading && cats.length === 0 && (
        <p className="py-10 text-center text-sm text-[#6d6a66]">
          Loading cat cards...
        </p>
      )}

      {!isLoading && needsSignIn && (
        <div className="mt-5 rounded-2xl border border-dashed border-[#d4c7b4] bg-white/45 p-8 text-center">
          <p className="text-sm font-medium text-gray-900">
            Sign in to view the cats list.
          </p>
          <p className="mt-1 text-sm text-[#6d6a66]">
            Cat records are protected for shelter users.
          </p>
        </div>
      )}

      {!isLoading && error && (
        <div className="mt-5 rounded-lg border border-red-300 bg-red-50 p-4">
          <p className="text-sm font-medium text-red-800">{error}</p>
          <button
            type="button"
            onClick={() => setRetryKey((key) => key + 1)}
            className="mt-2 text-sm font-semibold underline"
          >
            Retry loading cats
          </button>
        </div>
      )}

      {!isLoading && !needsSignIn && !error && cats.length === 0 && (
        <div className="mt-5 rounded-2xl border border-dashed border-[#d4c7b4] bg-white/45 p-8 text-center">
          <p className="text-sm text-[#6d6a66]">No cats found.</p>
        </div>
      )}

      {!isLoading && !needsSignIn && !error && (
        <p
          className="mt-4 text-sm font-medium text-[#6d6a66]"
          aria-live="polite"
        >
          Total cats matching filters: {total}
        </p>
      )}

      {cats.length > 0 && (
        <div
          className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          onClickCapture={(event) => {
            if (
              (event.target as HTMLElement).closest(
                "a[aria-label^='Open profile for ']",
              )
            ) {
              sessionStorage.setItem(
                "cat-list-pages",
                JSON.stringify({
                  query: window.location.search,
                  pages: currentPage,
                }),
              );
            }
          }}
        >
          {cats.map((cat) => (
            <CatCard
              key={cat.id}
              cat={cat}
              showTags={false}
              profileHref={`/cats/${cat.id}?${new URLSearchParams({ ...(search ? { search } : {}), ...(locationFilter ? { location: locationFilter } : {}), ...(tagFilter ? { tag: tagFilter } : {}), ...(intakeSourceFilter ? { intakeSource: intakeSourceFilter } : {}), ...(ageGroupFilter ? { ageGroup: ageGroupFilter } : {}), ...(searchArchived ? { archived: "true", ...(archivingReasonFilter ? { archivingReasonId: archivingReasonFilter } : {}), ...(archivedYearFilter ? { archivedYear: archivedYearFilter } : {}) } : {}) }).toString()}`}
            />
          ))}
        </div>
      )}

      <div ref={sentinelRef} aria-hidden="true" />
      {isLoading && cats.length > 0 && (
        <p className="py-4 text-center text-sm text-[#6d6a66]" role="status">
          Loading more cats...
        </p>
      )}
    </section>
  );
}

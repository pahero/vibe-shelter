import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catsApi, locationsApi, type CatCard } from "@/lib/api";
import { StrictMode } from "react";
import { HomeCatsList } from "./home-cats-list";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("HomeCatsList", () => {
  it("hides cat creation in read-only mode", () => {
    render(<HomeCatsList readOnly />);
    expect(screen.queryByRole("button", { name: "Add cat" })).toBeNull();
  });

  it("does not show the Trello import action in the cat list", () => {
    render(<HomeCatsList />);
    expect(
      screen.queryByRole("button", { name: "Import Trello card" }),
    ).not.toBeInTheDocument();
  });

  it("loads more cats on intersection and resets when searching", async () => {
    let intersect: IntersectionObserverCallback | undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      vi.fn(function (callback: IntersectionObserverCallback) {
        intersect = callback;
        return { observe: vi.fn(), disconnect: vi.fn(), unobserve: vi.fn() };
      }),
    );
    vi.spyOn(locationsApi, "listLocations").mockResolvedValue({
      data: [],
      total: 0,
      skip: 0,
      limit: 100,
    });
    vi.spyOn(catsApi, "listTags").mockResolvedValue([]);
    vi.spyOn(catsApi, "listArchivingReasons").mockResolvedValue([]);
    vi.spyOn(catsApi, "getMinimumArchivingYear").mockResolvedValue(null);
    const list = vi
      .spyOn(catsApi, "listCats")
      .mockImplementation(async (params) => ({
        data: params?.search
          ? []
          : Array.from(
              { length: params?.skip ? 1 : 6 },
              (_, index) =>
                ({
                  id: String((params?.skip ?? 0) + index),
                  name: `Cat ${(params?.skip ?? 0) + index}`,
                  sex: "UNKNOWN",
                  updatedAt: "2026-10-03T00:00:00.000Z",
                  tags: [],
                }) as unknown as CatCard,
            ),
        total: params?.search ? 0 : 7,
        skip: params?.skip ?? 0,
        limit: 6,
      }));

    render(<HomeCatsList />);
    await screen.findByRole("link", { name: "Open profile for Cat 0" });
    await waitFor(() => expect(intersect).toBeDefined());
    act(() =>
      intersect?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    await screen.findByRole("link", { name: "Open profile for Cat 6" });
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 6, limit: 6 }),
    );
    expect(screen.queryByText(/Page \d+ of/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search cats"), {
      target: { value: "missing" },
    });
    await screen.findByText("No cats found.");
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "missing", skip: 0 }),
    );
  });

  it("reloads saved batches before restoring scroll", async () => {
    sessionStorage.setItem(
      "cat-list-pages",
      JSON.stringify({ query: "", pages: 2 }),
    );
    sessionStorage.setItem("cat-list-scroll", "900");
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(locationsApi, "listLocations").mockResolvedValue({
      data: [],
      total: 0,
      skip: 0,
      limit: 100,
    });
    vi.spyOn(catsApi, "listTags").mockResolvedValue([]);
    vi.spyOn(catsApi, "listArchivingReasons").mockResolvedValue([]);
    vi.spyOn(catsApi, "getMinimumArchivingYear").mockResolvedValue(null);
    const list = vi
      .spyOn(catsApi, "listCats")
      .mockImplementation(async (params) => ({
        data: Array.from(
          { length: params?.skip ? 1 : 6 },
          (_, index) =>
            ({
              id: String((params?.skip ?? 0) + index),
              name: `Cat ${(params?.skip ?? 0) + index}`,
              sex: "UNKNOWN",
              updatedAt: "2026-10-03T00:00:00.000Z",
              tags: [],
            }) as unknown as CatCard,
        ),
        total: 7,
        skip: params?.skip ?? 0,
        limit: 6,
      }));
    render(
      <StrictMode>
        <HomeCatsList />
      </StrictMode>,
    );
    await screen.findByRole("link", { name: "Open profile for Cat 6" });
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 900));
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ skip: 6 }));
  });
});

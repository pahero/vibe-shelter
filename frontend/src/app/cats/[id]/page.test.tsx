import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CatProfilePage from "./page";
import { catsApi, locationsApi, type CatCard, type CatPhoto } from "@/lib/api";
import * as backend from "@/lib/backend";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "cat-1" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

const cat = {
  id: "cat-1",
  name: "Mila",
  nameNumber: 1,
  sex: "FEMALE",
  tags: [{ id: "tag-1", name: "Friendly", color: "#123456" }],
  isFlightCandidate: true,
  archivingReasonId: null,
} as unknown as CatCard;

describe("cat profile permissions", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/cats/cat-1#profile");
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.spyOn(catsApi, "getCatCard").mockResolvedValue(cat);
    vi.spyOn(catsApi, "listDocuments").mockResolvedValue([]);
    vi.spyOn(catsApi, "listPhotos").mockResolvedValue([]);
    vi.spyOn(catsApi, "listWeights").mockResolvedValue([]);
    vi.spyOn(catsApi, "listTags").mockResolvedValue([]);
    vi.spyOn(catsApi, "listHistory").mockResolvedValue({
      data: [],
      total: 0,
      skip: 0,
      limit: 50,
    });
    vi.spyOn(locationsApi, "listLocations").mockResolvedValue({
      data: [],
      total: 0,
      skip: 0,
      limit: 100,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows tags but hides profile actions and tag editing for viewers", async () => {
    vi.spyOn(backend, "authenticatedFetch").mockResolvedValue(
      new Response(JSON.stringify({ role: "viewer" }), { status: 200 }),
    );
    render(<CatProfilePage />);
    expect(await screen.findByText("Friendly")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Edit cat profile" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Unmark flight candidate" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive cat" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove Friendly tag" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Add tag" })).toBeNull();
  });

  it("keeps actions available to staff", async () => {
    vi.spyOn(backend, "authenticatedFetch").mockResolvedValue(
      new Response(JSON.stringify({ role: "staff" }), { status: 200 }),
    );
    render(<CatProfilePage />);
    expect(
      await screen.findByRole("button", { name: "Edit cat profile" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Unmark flight candidate" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Archive cat" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Remove Friendly tag" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Add tag" })).toBeVisible();
  });

  it("hides restore for viewers on archived cats", async () => {
    vi.mocked(catsApi.getCatCard).mockResolvedValue({
      ...cat,
      archivingReasonId: "reason-1",
    });
    vi.spyOn(backend, "authenticatedFetch").mockResolvedValue(
      new Response(JSON.stringify({ role: "viewer" }), { status: 200 }),
    );
    render(<CatProfilePage />);
    expect(await screen.findByText("Friendly")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Restore cat" })).toBeNull();
  });

  it.each(["viewer", "staff"] as const)(
    "shows weight history and only permits staff changes (role: %s)",
    async (role) => {
      window.history.replaceState({}, "", "/cats/cat-1#weight-history");
      vi.mocked(catsApi.listWeights).mockResolvedValue([
        {
          id: "weight-1",
          catId: "cat-1",
          weightKg: 4.25,
          measuredAt: "2026-12-01",
          createdAt: "2026-12-01",
        },
      ]);
      vi.spyOn(backend, "authenticatedFetch").mockResolvedValue(
        new Response(JSON.stringify({ role }), { status: 200 }),
      );
      render(<CatProfilePage />);
      expect(await screen.findByText("4.25 kg")).toBeVisible();
      if (role === "staff") {
        expect(
          await screen.findByRole("button", { name: "Add weight" }),
        ).toBeVisible();
        expect(
          screen.getByRole("button", { name: "Delete weight" }),
        ).toBeVisible();
      } else {
        expect(screen.queryByRole("button", { name: "Add weight" })).toBeNull();
        expect(
          screen.queryByRole("button", { name: "Delete weight" }),
        ).toBeNull();
        expect(screen.queryByText("Actions")).toBeNull();
      }
    },
  );

  it.each(["viewer", "staff"] as const)(
    "shows gallery mutation actions only to staff (role: %s)",
    async (role) => {
      window.history.replaceState({}, "", "/cats/cat-1#media");
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          disconnect() {}
        },
      );
      vi.mocked(catsApi.listPhotos).mockResolvedValue([
        {
          id: "p1",
          isPrimary: true,
          mediaType: "image",
          createdAt: "2026-01-02",
          url: "/one.jpg",
          downloadUrl: "/one.jpg",
        },
        {
          id: "p2",
          isPrimary: false,
          mediaType: "image",
          createdAt: "2026-01-01",
          url: "/two.jpg",
          downloadUrl: "/two.jpg",
        },
      ] as CatPhoto[]);
      vi.spyOn(backend, "authenticatedFetch").mockResolvedValue(
        new Response(JSON.stringify({ role }), { status: 200 }),
      );
      render(<CatProfilePage />);
      const photos = await screen.findAllByRole("button", {
        name: "Open image of Mila",
      });
      if (role === "staff") {
        expect(
          await screen.findByLabelText("Add photo or video"),
        ).toBeInTheDocument();
        expect(
          screen.getByLabelText("Upload document or image"),
        ).toBeInTheDocument();
      } else {
        expect(screen.queryByLabelText("Add photo or video")).toBeNull();
        expect(screen.queryByLabelText("Upload document or image")).toBeNull();
      }
      fireEvent.click(
        screen.getAllByRole("button", { name: "Photo actions for Mila" })[0],
      );
      expect(screen.queryByRole("button", { name: "Delete" }) !== null).toBe(
        role === "staff",
      );
      fireEvent.click(photos[0]);
      const dialog = screen.getByRole("dialog", { name: "Photo of Mila" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Actions" }));
      expect(within(dialog).getByText("Download")).toBeVisible();
      expect(
        within(dialog).queryByRole("button", { name: "Adjust photo frame" }) !==
          null,
      ).toBe(role === "staff");
      expect(
        within(dialog).queryByRole("button", { name: "Delete" }) !== null,
      ).toBe(role === "staff");
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Next photo" }),
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "Actions" }));
      expect(
        within(dialog).queryByRole("button", { name: "Make primary" }) !== null,
      ).toBe(role === "staff");
    },
  );
});

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { EditShelterClient } from "./edit-shelter-client";

const user = (id: string, fullName: string) => ({
  id,
  fullName,
  email: `${id}@example.com`,
  status: "active",
  role: "staff",
  isTest: false,
});

beforeEach(() => {
  vi.restoreAllMocks();
});

it("opens the organizations and vet clinics section", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/locations"))
        return Response.json({ data: [], total: 0, skip: 0, limit: 100 });
      if (
        url.includes("/admin/users") ||
        url.endsWith("/users") ||
        url.includes("/api/organizations") ||
        url.includes("/api/vet-clinics")
      )
        return Response.json([]);
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Organizations and vet clinics",
    }),
  );
  expect(
    await screen.findByRole("heading", { name: "Organizations", level: 2 }),
  ).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Vet clinics", level: 2 }),
  ).toBeVisible();
});

it("shows a yellow star only for favorite locations and sublocations", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/admin/users")) return Response.json([]);
      if (url.includes("/api/locations"))
        return Response.json({
          data: [
            {
              id: "parent",
              name: "Favorite house",
              status: "ACTIVE",
              owners: [],
              isFavorite: true,
            },
            {
              id: "child",
              name: "Favorite room",
              parentId: "parent",
              status: "ACTIVE",
              owners: [],
              isFavorite: true,
            },
            {
              id: "other",
              name: "Other house",
              status: "ACTIVE",
              owners: [],
              isFavorite: false,
            },
          ],
          total: 3,
          skip: 0,
          limit: 100,
        });
      throw new Error(`Unexpected request ${url}`);
    }),
  );
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  const house = await screen.findByText("Favorite house");
  const room = screen.getByText("Favorite room");
  const other = screen.getByText("Other house");
  for (const location of [house, room]) {
    expect(
      within(location).getByRole("img", { name: "Favorite location" }),
    ).toHaveClass("text-yellow-500");
  }
  expect(
    within(other).queryByRole("img", { name: "Favorite location" }),
  ).not.toBeInTheDocument();
});

it("assigns multiple responsible users when creating a location", async () => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/admin/users"))
        return Response.json([
          user("admin", "Admin"),
          user("first", "First User"),
          user("second", "Second User"),
        ]);
      if (url.includes("/api/locations") && init?.method === "POST")
        return Response.json({ id: "location" });
      if (url.includes("/api/locations"))
        return Response.json({ data: [], total: 0, skip: 0, limit: 100 });
      throw new Error(`Unexpected request ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add location" }));
  expect(screen.queryByLabelText("Favorite")).not.toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("New location name"), {
    target: { value: "House" },
  });
  fireEvent.click(screen.getByLabelText("First User"));
  fireEvent.click(screen.getByLabelText("Second User"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          String(url).includes("/api/locations") &&
          options?.method === "POST" &&
          JSON.stringify(JSON.parse(String(options.body)).ownerIds) ===
            JSON.stringify(["first", "second"]),
      ),
    ).toBe(true),
  );
});

it("shows owners and saves changes to an existing location", async () => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/admin/users"))
        return Response.json([
          user("admin", "Admin"),
          user("first", "First User"),
          user("second", "Second User"),
        ]);
      if (url.includes("/api/locations") && init?.method === "PATCH")
        return Response.json({ id: "location" });
      if (url.includes("/api/locations"))
        return Response.json({
          data: [
            {
              id: "location",
              name: "House",
              isFavorite: false,
              status: "ACTIVE",
              owners: [
                {
                  id: "first",
                  fullName: "First User",
                  email: "first@example.com",
                  status: "ACTIVE",
                  deletedAt: null,
                },
              ],
            },
          ],
          total: 1,
          skip: 0,
          limit: 100,
        });
      throw new Error(`Unexpected request ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  expect(await screen.findByText("First User")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit House" }));
  fireEvent.click(screen.getByLabelText("Favorite"));
  expect(screen.getByLabelText("First User")).toBeChecked();
  fireEvent.click(screen.getByLabelText("First User"));
  fireEvent.click(screen.getByLabelText("Second User"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          String(url).includes("/api/locations/location") &&
          options?.method === "PATCH" &&
          JSON.parse(String(options.body)).isFavorite === true &&
          JSON.stringify(JSON.parse(String(options.body)).ownerIds) ===
            JSON.stringify(["second"]),
      ),
    ).toBe(true),
  );
});

it("edits a sublocation's favorite flag", async () => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/admin/users")) return Response.json([]);
      if (url.includes("/api/locations") && init?.method === "PATCH")
        return Response.json({ id: "child" });
      if (url.includes("/api/locations"))
        return Response.json({
          data: [
            {
              id: "parent",
              name: "Parent",
              status: "ACTIVE",
              owners: [],
              isFavorite: false,
            },
            {
              id: "child",
              name: "Room",
              parentId: "parent",
              status: "ACTIVE",
              owners: [],
              isFavorite: false,
            },
          ],
          total: 2,
          skip: 0,
          limit: 100,
        });
      throw new Error(`Unexpected request ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Room" }));
  fireEvent.click(screen.getByLabelText("Favorite"));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          String(url).includes("/api/locations/child") &&
          options?.method === "PATCH" &&
          JSON.parse(String(options.body)).isFavorite === true,
      ),
    ).toBe(true),
  );
});

it("closes the sublocation form after adding a sublocation", async () => {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/admin/users"))
        return Response.json([
          user("admin", "Admin"),
          user("first", "First User"),
        ]);
      if (url.includes("/api/locations") && init?.method === "POST")
        return Response.json({ id: "sublocation" });
      if (url.includes("/api/locations"))
        return Response.json({
          data: [
            {
              id: "parent",
              name: "House",
              status: "ACTIVE",
              owners: [
                {
                  id: "first",
                  fullName: "First User",
                  email: "first@example.com",
                  status: "ACTIVE",
                  deletedAt: null,
                },
              ],
            },
          ],
          total: 1,
          skip: 0,
          limit: 100,
        });
      throw new Error(`Unexpected request ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<EditShelterClient currentUser={{ id: "admin", role: "admin" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit House" }));
  fireEvent.click(
    screen.getByRole("button", { name: "Show sublocation form" }),
  );
  fireEvent.change(screen.getByPlaceholderText("Sublocation name"), {
    target: { value: "Room 1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url, options]) => {
        if (
          !String(url).includes("/api/locations") ||
          options?.method !== "POST"
        )
          return false;
        return (
          JSON.stringify(JSON.parse(String(options.body))) ===
          JSON.stringify({
            name: "Room 1",
            ownerIds: ["first"],
            parentId: "parent",
          })
        );
      }),
    ).toBe(true),
  );
  expect(
    screen.queryByPlaceholderText("Sublocation name"),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: "Show sublocation form" }),
  );
  expect(screen.getByPlaceholderText("Sublocation name")).toBeVisible();
});

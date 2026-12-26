import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PartnerDirectoryClient } from "./partner-directory-client";

type TestOrganization = {
  id: string;
  name: string;
  deletedAt?: string | null;
  responsibleUserId: string;
  responsibleUser: {
    id: string;
    fullName: string;
    email: string;
    status: "ACTIVE" | "INACTIVE";
    deletedAt: string | null;
  };
};
type TestClinic = {
  id: string;
  name: string;
  deletedAt?: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
};
const users = [
  {
    id: "one",
    fullName: "Alice",
    email: "alice@example.com",
    status: "active",
    isTest: false,
  },
  {
    id: "two",
    fullName: "Bob",
    email: "bob@example.com",
    status: "active",
    isTest: false,
  },
  {
    id: "inactive",
    fullName: "Inactive",
    email: "inactive@example.com",
    status: "inactive",
    isTest: false,
  },
];

function installFetch(options?: {
  organizations?: TestOrganization[];
  clinics?: TestClinic[];
}) {
  let organizations = [...(options?.organizations ?? [])];
  let clinics = [...(options?.clinics ?? [])];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/users")) return Response.json(users);
      if (url.includes("/api/organizations")) {
        if (method === "GET")
          return Response.json(
            url.includes("includeDeleted=true")
              ? organizations
              : organizations.filter((item) => !item.deletedAt),
          );
        if (method === "POST" && url.endsWith("/restore")) {
          const id = url.split("/").at(-2);
          organizations = organizations.map((item) =>
            item.id === id ? { ...item, deletedAt: null } : item,
          );
          return Response.json({ id });
        }
        if (method === "DELETE") {
          const id = url.split("/").pop();
          organizations = organizations.map((item) =>
            item.id === id
              ? { ...item, deletedAt: "2026-01-01T00:00:00.000Z" }
              : item,
          );
          return new Response(null, { status: 204 });
        }
        const body = JSON.parse(String(init?.body)) as {
          name: string;
          responsibleUserId: string;
        };
        const user = users.find((item) => item.id === body.responsibleUserId)!;
        const id = method === "POST" ? "new-org" : url.split("/").pop()!;
        const organization: TestOrganization = {
          id,
          ...body,
          responsibleUser: {
            id: user.id,
            fullName: user.fullName,
            email: user.email,
            status: user.status === "active" ? "ACTIVE" : "INACTIVE",
            deletedAt: null,
          },
        };
        organizations = [
          ...organizations.filter((item) => item.id !== id),
          organization,
        ];
        return Response.json({ id });
      }
      if (url.includes("/api/vet-clinics")) {
        if (method === "GET")
          return Response.json(
            url.includes("includeDeleted=true")
              ? clinics
              : clinics.filter((item) => !item.deletedAt),
          );
        if (method === "POST" && url.endsWith("/restore")) {
          const id = url.split("/").at(-2);
          clinics = clinics.map((item) =>
            item.id === id ? { ...item, deletedAt: null } : item,
          );
          return Response.json({ id });
        }
        if (method === "DELETE") {
          const id = url.split("/").pop();
          clinics = clinics.map((item) =>
            item.id === id
              ? { ...item, deletedAt: "2026-01-01T00:00:00.000Z" }
              : item,
          );
          return new Response(null, { status: 204 });
        }
        const body = JSON.parse(String(init?.body)) as Omit<TestClinic, "id">;
        const id = method === "POST" ? "new-clinic" : url.split("/").pop()!;
        clinics = [
          ...clinics.filter((item) => item.id !== id),
          { id, ...body },
        ];
        return Response.json({ id });
      }
      throw new Error(`Unexpected request ${method} ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

it("independently shows deleted records and restores them", async () => {
  const fetchMock = installFetch({
    organizations: [
      {
        id: "org",
        name: "Old rescue",
        deletedAt: "2026-01-01T00:00:00.000Z",
        responsibleUserId: "one",
        responsibleUser: {
          id: "one",
          fullName: "Alice",
          email: "alice@example.com",
          status: "ACTIVE",
          deletedAt: null,
        },
      },
      {
        id: "active-org",
        name: "Active rescue",
        responsibleUserId: "one",
        responsibleUser: {
          id: "one",
          fullName: "Alice",
          email: "alice@example.com",
          status: "ACTIVE",
          deletedAt: null,
        },
      },
    ],
    clinics: [
      {
        id: "clinic",
        name: "Old vet",
        deletedAt: "2026-01-01T00:00:00.000Z",
        email: null,
        phone: null,
        address: null,
      },
      {
        id: "active-clinic",
        name: "Active vet",
        email: null,
        phone: null,
        address: null,
      },
    ],
  });
  render(<PartnerDirectoryClient />);
  await screen.findByRole("heading", { name: "Active rescue" });
  expect(
    screen.queryByRole("heading", { name: "Old rescue" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Old vet" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Show deleted organizations"));
  const oldOrganization = screen
    .getByRole("heading", { name: "Old rescue" })
    .closest("article")!;
  expect(within(oldOrganization).getByText("Deleted")).toBeVisible();
  expect(
    within(oldOrganization).queryByRole("button", { name: /Edit/ }),
  ).not.toBeInTheDocument();
  expect(
    within(oldOrganization).queryByRole("button", { name: /Delete/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Old vet" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Show deleted vet clinics"));
  const oldClinic = screen
    .getByRole("heading", { name: "Old vet" })
    .closest("article")!;
  expect(within(oldClinic).getByText("Deleted")).toBeVisible();
  expect(
    within(oldClinic).queryByRole("button", { name: /Edit/ }),
  ).not.toBeInTheDocument();
  expect(
    within(oldClinic).queryByRole("button", { name: /Delete/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Show deleted organizations"));
  expect(
    screen.queryByRole("heading", { name: "Old rescue" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Old vet" })).toBeVisible();
  fireEvent.click(screen.getByLabelText("Show deleted organizations"));
  const organizationToRestore = screen
    .getByRole("heading", { name: "Old rescue" })
    .closest("article")!;
  fireEvent.click(
    within(organizationToRestore).getByRole("button", {
      name: "Restore organization Old rescue",
    }),
  );
  await waitFor(() =>
    expect(
      within(organizationToRestore).queryByText("Deleted"),
    ).not.toBeInTheDocument(),
  );
  fireEvent.click(
    within(oldClinic).getByRole("button", {
      name: "Restore vet clinic Old vet",
    }),
  );
  await waitFor(() =>
    expect(within(oldClinic).queryByText("Deleted")).not.toBeInTheDocument(),
  );
  fireEvent.click(screen.getByLabelText("Show deleted organizations"));
  fireEvent.click(screen.getByLabelText("Show deleted vet clinics"));
  expect(screen.getByRole("heading", { name: "Old rescue" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Old vet" })).toBeVisible();
  expect(
    fetchMock.mock.calls.some(([url]) =>
      String(url).includes("/api/organizations?includeDeleted=true"),
    ),
  ).toBe(true);
  expect(
    fetchMock.mock.calls.some(([url]) =>
      String(url).includes("/api/vet-clinics?includeDeleted=true"),
    ),
  ).toBe(true);
});

it("creates and edits an organization with an active responsible user", async () => {
  const fetchMock = installFetch();
  render(<PartnerDirectoryClient />);
  expect(await screen.findByText("No organizations yet.")).toBeVisible();
  expect(screen.getByText("No vet clinics yet.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Add organization" }));
  const form = screen.getByRole("form", { name: "New organization" });
  expect(
    within(form).queryByRole("option", { name: "Inactive (inactive)" }),
  ).not.toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText(/^Name/), {
    target: { value: "  Rescue  " },
  });
  fireEvent.change(within(form).getByLabelText(/^Responsible user/), {
    target: { value: "one" },
  });
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("heading", { name: "Rescue" })).toBeVisible();
  expect(screen.getByText("Responsible user: Alice")).toBeVisible();
  expect(
    fetchMock.mock.calls.some(
      ([url, init]) =>
        String(url).endsWith("/api/organizations") &&
        init?.method === "POST" &&
        String(init.body).includes('"name":"Rescue"'),
    ),
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Edit organization Rescue" }),
  );
  const edit = screen.getByRole("form", { name: "Edit organization" });
  fireEvent.change(within(edit).getByLabelText(/^Name/), {
    target: { value: "Rescue updated" },
  });
  fireEvent.change(within(edit).getByLabelText(/^Responsible user/), {
    target: { value: "two" },
  });
  fireEvent.click(within(edit).getByRole("button", { name: "Save" }));
  expect(
    await screen.findByRole("heading", { name: "Rescue updated" }),
  ).toBeVisible();
  expect(screen.getByText("Responsible user: Bob")).toBeVisible();
  expect(
    fetchMock.mock.calls.some(
      ([url, init]) =>
        String(url).endsWith("/api/organizations/new-org") &&
        init?.method === "PATCH",
    ),
  ).toBe(true);
});

it("creates and edits a clinic, clearing optional contact details", async () => {
  const fetchMock = installFetch();
  render(<PartnerDirectoryClient />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Add vet clinic" }),
  );
  const form = screen.getByRole("form", { name: "New vet clinic" });
  fireEvent.change(within(form).getByLabelText(/^Name/), {
    target: { value: " Vet " },
  });
  fireEvent.change(within(form).getByLabelText("Email"), {
    target: { value: "vet@example.com" },
  });
  fireEvent.change(within(form).getByLabelText("Phone number"), {
    target: { value: " 123 " },
  });
  fireEvent.change(within(form).getByLabelText("Address"), {
    target: { value: " Street " },
  });
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("heading", { name: "Vet" })).toBeVisible();
  expect(screen.getByText("vet@example.com")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit vet clinic Vet" }));
  const edit = screen.getByRole("form", { name: "Edit vet clinic" });
  fireEvent.change(within(edit).getByLabelText("Email"), {
    target: { value: "" },
  });
  fireEvent.change(within(edit).getByLabelText("Phone number"), {
    target: { value: "" },
  });
  fireEvent.change(within(edit).getByLabelText("Address"), {
    target: { value: "" },
  });
  fireEvent.click(within(edit).getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(screen.queryByText("vet@example.com")).not.toBeInTheDocument(),
  );
  expect(
    fetchMock.mock.calls.some(
      ([url, init]) =>
        String(url).endsWith("/api/vet-clinics/new-clinic") &&
        init?.method === "PATCH" &&
        JSON.stringify(JSON.parse(String(init.body))) ===
          JSON.stringify({
            name: "Vet",
            email: null,
            phone: null,
            address: null,
          }),
    ),
  ).toBe(true);
});

it.each(["organization", "clinic"] as const)(
  "confirms, deletes and restores a %s",
  async (kind) => {
    const fetchMock = installFetch({
      organizations: [
        {
          id: "org",
          name: "Rescue",
          responsibleUserId: "one",
          responsibleUser: {
            id: "one",
            fullName: "Alice",
            email: "alice@example.com",
            status: "ACTIVE",
            deletedAt: null,
          },
        },
      ],
      clinics: [
        { id: "clinic", name: "Vet", email: null, phone: null, address: null },
      ],
    });
    render(<PartnerDirectoryClient />);
    const name = kind === "organization" ? "Rescue" : "Vet";
    const label = kind === "organization" ? "organization" : "vet clinic";
    fireEvent.click(
      await screen.findByRole("button", { name: `Delete ${label} ${name}` }),
    );
    let dialog = screen.getByRole("region", { name: `Delete ${name}?` });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name })).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: `Delete ${label} ${name}` }),
    );
    dialog = screen.getByRole("region", { name: `Delete ${name}?` });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo delete" }));
    expect(await screen.findByRole("heading", { name })).toBeVisible();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith(
            `/${kind === "organization" ? "org" : "clinic"}/restore`,
          ) && init?.method === "POST",
      ),
    ).toBe(true);
  },
);

it("reports loading failures and retries without showing empty lists", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/users")) return Response.json(users);
    if (String(input).includes("/api/organizations"))
      return Response.json({ message: "Unavailable" }, { status: 500 });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PartnerDirectoryClient />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
  expect(screen.queryByText("No organizations yet.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).includes("/api/organizations"),
      ),
    ).toHaveLength(2),
  );
});

it("keeps a failed clinic form and reports the server error", async () => {
  const fetchMock = installFetch();
  const implementation = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input).endsWith("/api/vet-clinics") && init?.method === "POST")
      return Response.json(
        { message: "Could not save clinic" },
        { status: 400 },
      );
    return implementation(input, init);
  });
  render(<PartnerDirectoryClient />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Add vet clinic" }),
  );
  const form = screen.getByRole("form", { name: "New vet clinic" });
  fireEvent.change(within(form).getByLabelText(/^Name/), {
    target: { value: "  " },
  });
  fireEvent.submit(form);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Vet clinic name is required.",
  );
  fireEvent.change(within(form).getByLabelText(/^Name/), {
    target: { value: "Clinic" },
  });
  fireEvent.submit(form);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save clinic",
  );
  expect(within(form).getByLabelText(/^Name/)).toHaveValue("Clinic");
  fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
  expect(
    screen.queryByRole("form", { name: "New vet clinic" }),
  ).not.toBeInTheDocument();
});

it("offers a replacement user if undoing an organization deletion fails", async () => {
  const fetchMock = installFetch({
    organizations: [
      {
        id: "org",
        name: "Rescue",
        responsibleUserId: "one",
        responsibleUser: {
          id: "one",
          fullName: "Alice",
          email: "alice@example.com",
          status: "ACTIVE",
          deletedAt: null,
        },
      },
    ],
  });
  const implementation = fetchMock.getMockImplementation()!;
  let firstRestore = true;
  fetchMock.mockImplementation(async (input, init) => {
    if (
      String(input).endsWith("/api/organizations/org/restore") &&
      firstRestore
    ) {
      firstRestore = false;
      return Response.json(
        { message: "Responsible user is unavailable" },
        { status: 400 },
      );
    }
    return implementation(input, init);
  });
  render(<PartnerDirectoryClient />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete organization Rescue" }),
  );
  fireEvent.click(
    within(screen.getByRole("region", { name: "Delete Rescue?" })).getByRole(
      "button",
      { name: "Delete" },
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Undo delete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Responsible user is unavailable",
  );
  fireEvent.change(
    screen.getByLabelText("Replacement responsible user, if needed"),
    { target: { value: "two" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo delete" }));
  expect(await screen.findByRole("heading", { name: "Rescue" })).toBeVisible();
  expect(
    fetchMock.mock.calls.some(
      ([url, init]) =>
        String(url).endsWith("/api/organizations/org/restore") &&
        JSON.parse(String(init?.body)).responsibleUserId === "two",
    ),
  ).toBe(true);
});

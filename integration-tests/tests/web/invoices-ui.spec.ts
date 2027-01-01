import { expect, test } from "@playwright/test";
import { loginViaApi } from "../support/backend-helpers";
import { getTestEnv } from "../support/env";

test("admin can open the invoice importer and must select a clinic before uploading", async ({
  page,
}) => {
  const { adminTestUser } = getTestEnv();
  await loginViaApi(page, adminTestUser.email, adminTestUser.password);
  await page.goto("/shelter-management");

  const invoices = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/invoices" &&
      response.request().method() === "GET",
  );
  await page.getByRole("button", { name: "Invoices", exact: true }).click();
  expect((await invoices).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Import clinic invoice" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Vet clinic" })).toHaveValue(
    "",
  );
  await expect(page.getByLabel("PDF file")).toHaveCount(0);
});

test("admin can opt in to viewing deleted invoices", async ({ page }) => {
  const { adminTestUser } = getTestEnv();
  await loginViaApi(page, adminTestUser.email, adminTestUser.password);
  await page.goto("/shelter-management");
  await page.getByRole("button", { name: "Invoices", exact: true }).click();

  const checkbox = page.getByRole("checkbox", {
    name: "Show deleted invoices",
  });
  await expect(checkbox).not.toBeChecked();
  const listed = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/invoices" &&
      url.searchParams.get("includeDeleted") === "true" &&
      response.request().method() === "GET"
    );
  });
  await checkbox.check();
  expect((await listed).status()).toBe(200);
  await expect(checkbox).toBeChecked();
});

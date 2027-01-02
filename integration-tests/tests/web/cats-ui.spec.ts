import { expect, test, type Page } from "@playwright/test";
import {
  catPhotoPath,
  createCatViaApi,
  createLocationViaApi,
  loginViaApi,
  uploadCatPhotoViaApi,
} from "../support/backend-helpers";
import { BACKEND_URL, getTestEnv, uniqueName } from "../support/env";

async function authenticateAsStaff(page: Page) {
  const { staffTestUser } = getTestEnv();
  await loginViaApi(page, staffTestUser.email, staffTestUser.password);
}

test.describe("cats UI", () => {
  test("transactions section is visible only to admins and is accessible from the menu", async ({
    page,
  }) => {
    const { adminTestUser, staffTestUser } = getTestEnv();
    await loginViaApi(page, adminTestUser.email, adminTestUser.password);
    const location = await createLocationViaApi(
      page,
      uniqueName("Transaction location"),
    );
    const cat = await createCatViaApi(page, {
      name: uniqueName("Transactions"),
      locationId: location.id,
    });
    await page.goto(`/cats/${cat.id}`);
    await page.getByRole("button", { name: "More sections" }).click();
    const response = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/cats/${cat.id}/transactions` &&
        response.request().method() === "GET",
    );
    await page
      .getByRole("button", { name: "Transactions", exact: true })
      .click();
    expect((await response).status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Transactions", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("No transactions for this cat.")).toBeVisible();
    await expect(page.getByText("No debt")).toBeVisible();

    await page.context().clearCookies();
    await loginViaApi(page, staffTestUser.email, staffTestUser.password);
    await page.goto(`/cats/${cat.id}#transactions`);
    await page.reload();
    await page.getByRole("button", { name: "More sections" }).click();
    await expect(
      page.getByRole("button", { name: "Transactions", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Transactions", exact: true }),
    ).toHaveCount(0);
  });
  test("Trello card import is restricted to owners", async ({ page }) => {
    await authenticateAsStaff(page);
    const response = await page.request.post(
      `${BACKEND_URL}/api/cats/import/trello`,
      { data: { trelloUrl: "https://trello.com/c/card123" } },
    );

    expect(response.status()).toBe(403);

    const attachmentsResponse = await page.request.post(
      `${BACKEND_URL}/api/cats/import/trello-attachments`,
      { data: { trelloUrl: "https://trello.com/c/card123" } },
    );
    expect(attachmentsResponse.status()).toBe(403);
  });

  test("user can create a cat with a unique prefix, upload a photo and find it via search", async ({
    page,
  }) => {
    const locationName = uniqueName("Cat Housing Location");
    const catName = uniqueName("Misty");
    const microchip = `CHIP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    await authenticateAsStaff(page);
    await page.goto("/");

    await createLocationViaApi(page, locationName);
    await page.reload();

    await page.getByRole("button", { name: "Add cat" }).click();

    const form = page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Add cat" }) });
    await expect(form.getByLabel("Location")).toBeEnabled();
    await expect(form.getByLabel("Comment")).toHaveCount(1);
    await expect(form.getByLabel("Intake details")).toHaveCount(0);
    await expect(form.locator('option[value="SHELTER_VOLUNTEER"]')).toHaveText(
      "FOLC volunteer",
    );

    await form.getByLabel("Name *").fill(catName);
    await form.getByLabel("Color").fill("Grey-white");
    await form.getByLabel("Sex *").selectOption("FEMALE");
    await form.getByLabel("Neutering status *").selectOption("STERILIZED");
    await form.getByLabel("Location").selectOption({ label: locationName });
    await form.getByLabel("Microchip number").fill(microchip);
    await form.getByRole("button", { name: "Add cat" }).click();

    await expect(page.getByText(`${catName} was added.`)).toBeVisible();

    // The new cat is findable on the first page via search.
    await page.getByLabel("Search cats").fill(catName);
    await expect(page.getByRole("heading", { name: catName })).toBeVisible();

    // Open the profile and upload cat1.jpg; as the first photo it becomes primary.
    await page
      .getByRole("link", { name: `Open profile for ${catName}` })
      .click();
    await page.waitForURL(/\/cats\/[a-z0-9-]+/);
    const catId = new URL(page.url()).pathname.split("/").pop() as string;
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Gallery" }).click();

    // Prove the photo actually reached the backend and was accepted: capture the
    // upload request and assert a 201 response, not just DOM changes.
    const uploadResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/cats/${catId}/photos`) &&
        res.request().method() === "POST",
    );
    await page
      .locator('input[type="file"][accept^="image/"]')
      .setInputFiles(catPhotoPath("cat1.jpg"));
    const uploadResponse = await uploadResponsePromise;
    expect(uploadResponse.status()).toBe(201);

    await expect(
      page.getByRole("button", { name: `Open image of ${catName}` }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Expand image of ${catName}` }),
    ).toBeVisible();
    const photoActions = page.getByRole("button", {
      name: `Photo actions for ${catName}`,
    });
    await photoActions.click();
    await expect(page.getByRole("link", { name: "Download" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    await photoActions.click();

    const documentUploadStatuses: number[] = [];
    const collectDocumentUpload = (response: {
      url(): string;
      request(): { method(): string };
      status(): number;
    }) => {
      if (
        response.url().includes(`/api/cats/${catId}/documents`) &&
        response.request().method() === "POST"
      ) {
        documentUploadStatuses.push(response.status());
      }
    };
    page.on("response", collectDocumentUpload);
    await page
      .getByLabel("Upload document or image")
      .setInputFiles([catPhotoPath("cat1.jpg"), catPhotoPath("cat2.jpg")]);
    await expect.poll(() => documentUploadStatuses).toHaveLength(2);
    page.off("response", collectDocumentUpload);
    expect(documentUploadStatuses).toEqual([201, 201]);
    await expect(
      page.getByRole("button", { name: "Open image document cat1.jpg" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open image document cat2.jpg" }),
    ).toBeVisible();
    const documentActions = page.getByRole("button", {
      name: "Document actions for cat1.jpg",
    });
    await documentActions.click();
    await expect(page.getByRole("link", { name: "Download" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    await documentActions.click();
    await page.getByLabel("Upload document or image").setInputFiles({
      name: "record.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
    await expect(page.getByText("record.pdf", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Download document" }),
    ).toHaveAttribute(
      "href",
      expect.stringContaining(`/api/cats/${catId}/documents/`),
    );
    await page
      .getByRole("button", { name: "Open image document cat1.jpg" })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Image document: cat1.jpg" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Delete document" }),
    ).toHaveCount(1);
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "Download", exact: true }),
    ).toHaveAttribute(
      "href",
      expect.stringContaining(`/api/cats/${catId}/documents/`),
    );
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Open image document cat1.jpg" }),
    ).toHaveCount(0);
  });

  test("user can open a cat profile from the cats list", async ({ page }) => {
    const locationName = uniqueName("Profile Location");
    const catName = uniqueName("Oliver");

    await authenticateAsStaff(page);
    await page.goto("/");

    const location = await createLocationViaApi(page, locationName);
    await createCatViaApi(page, { name: catName, locationId: location.id });
    await page.reload();

    await page.getByLabel("Search cats").fill(catName);
    await page
      .getByRole("link", { name: `Open profile for ${catName}` })
      .click();

    await expect(page).toHaveURL(/\/cats\/[a-z0-9-]+(?:\?.*)?(?:#.*)?$/);
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Edit cat profile" }),
    ).toBeVisible();
  });

  test("returning from a cat restores the infinite list scroll position", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 600, height: 700 });
    await authenticateAsStaff(page);
    await page.goto("/");
    const location = await createLocationViaApi(
      page,
      uniqueName("Scroll location"),
    );
    const prefix = uniqueName("Scroll cats");
    for (let index = 0; index < 14; index++) {
      await createCatViaApi(page, {
        name: `${prefix} ${index}`,
        locationId: location.id,
      });
    }
    await page.reload();
    await page.getByLabel("Search cats").fill(prefix);
    const links = page.getByRole("link", {
      name: /Open profile for/,
    });
    await expect(links).toHaveCount(6);
    await links.last().scrollIntoViewIfNeeded();
    await expect.poll(() => links.count()).toBeGreaterThan(6);
    const target = links.nth(6);
    const name = await target.getAttribute("aria-label");
    await target.scrollIntoViewIfNeeded();
    const position = await page.evaluate(() => window.scrollY);
    expect(position).toBeGreaterThan(100);
    await target.click();
    await expect(page).toHaveURL(/\/cats\//);
    await page.getByRole("link", { name: "Back to home" }).click();
    await expect(page.getByRole("link", { name: name! })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(position - 100);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(
      position + 100,
    );
  });

  test("cat profile shows the parent and sublocation together", async ({
    page,
  }) => {
    const parent = await createLocationViaApi(
      page,
      uniqueName("Profile parent"),
    );
    const sublocation = await createLocationViaApi(
      page,
      uniqueName("Profile sublocation"),
      parent.id,
    );
    const catName = uniqueName("Sublocation cat");
    await authenticateAsStaff(page);
    const cat = await createCatViaApi(page, {
      name: catName,
      locationId: sublocation.id,
    });

    await page.goto(`/cats/${cat.id}`);

    await expect(
      page.getByText(`${parent.name}, ${sublocation.name}`, { exact: true }),
    ).toHaveCount(2);
  });

  test("filters the cats list by intake source", async ({ page }) => {
    await authenticateAsStaff(page);
    const location = await createLocationViaApi(
      page,
      uniqueName("Intake source location"),
    );
    const zoiCatName = uniqueName("Zoi intake");
    const otherCatName = uniqueName("Other intake");
    await createCatViaApi(page, {
      name: zoiCatName,
      locationId: location.id,
      intakeSource: "ZOI",
    });
    await createCatViaApi(page, {
      name: otherCatName,
      locationId: location.id,
      intakeSource: "OTHER",
    });

    await page.goto("/");
    await page.getByLabel("Search cats").fill(zoiCatName);
    await page.getByRole("button", { name: "Filters" }).click();
    await page.getByLabel("Intake source").selectOption("ZOI");

    await expect(
      page.getByRole("link", { name: `Open profile for ${zoiCatName}` }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Open profile for ${otherCatName}` }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(
      page.getByRole("link", { name: `Open profile for ${zoiCatName}` }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Open profile for ${otherCatName}` }),
    ).toBeVisible();
  });

  test("cat profile places the full-width comment before the adoption fields", async ({
    page,
  }) => {
    await authenticateAsStaff(page);
    const location = await createLocationViaApi(
      page,
      uniqueName("Profile details location"),
    );
    const comment = uniqueName("Profile comment");
    const cat = await createCatViaApi(page, {
      name: uniqueName("Profile details cat"),
      locationId: location.id,
      intakeDetails: comment,
      adopterName: "Jordan Adopter",
      adopterAddress: "45 Travel Road",
      adopterCountry: "CY",
    });

    await page.goto(`/cats/${cat.id}`);

    const commentField = page
      .locator("dt", { hasText: "Comment" })
      .locator("..");
    const adoptionSection = commentField.locator(
      "xpath=following-sibling::*[1]",
    );

    await expect(commentField).toHaveClass(/sm:col-span-2/);
    await expect(commentField).toContainText(comment);
    await expect(adoptionSection).toHaveText("Adoption");
  });

  test("cat name numbers display, increment on rename, and can be edited uniquely", async ({
    page,
  }) => {
    const catName = uniqueName("Numbered Cat");
    const otherName = uniqueName("Other Cat");

    await authenticateAsStaff(page);
    const location = await createLocationViaApi(
      page,
      uniqueName("Cat numbering location"),
    );
    const firstCat = await createCatViaApi(page, { name: catName });
    const secondCat = await createCatViaApi(page, {
      name: otherName,
      locationId: location.id,
    });

    await page.goto(`/cats/${secondCat.id}`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `${otherName} #1`,
        exact: true,
      }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Edit cat profile" }).click();
    await page.getByLabel("Cat name").fill(catName);
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Cat details were updated.")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `${catName} #2`,
        exact: true,
      }),
    ).toBeVisible();

    await page.goto("/");
    await page.getByLabel("Search cats").fill(catName);
    await expect(
      page.getByRole("heading", { name: `${catName} #1`, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `${catName} #2`, exact: true }),
    ).toBeVisible();
    expect(firstCat.id).not.toBe(secondCat.id);
  });

  test("user can edit cat details and see them reflected on the profile", async ({
    page,
  }) => {
    const locationName = uniqueName("Edit Location");
    const catName = uniqueName("Original Name");
    const updatedName = uniqueName("Renamed Cat");
    const updatedColor = `Marmalade-${Date.now()}`;

    await authenticateAsStaff(page);
    await page.goto("/");

    const location = await createLocationViaApi(page, locationName);
    const cat = await createCatViaApi(page, {
      name: catName,
      locationId: location.id,
      color: "Grey-white",
    });

    await page.goto(`/cats/${cat.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Edit cat profile" }).click();
    await page.getByLabel("Cat name").fill(updatedName);
    await page.getByLabel("Color").fill(updatedColor);
    await page.getByLabel("Adopter country").selectOption("DE");
    await page.getByRole("checkbox", { name: "Traces" }).check();
    await page.getByRole("button", { name: "Save details" }).click();

    await expect(page.getByText("Cat details were updated.")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: updatedName }),
    ).toBeVisible();

    const details = page.locator("dl");
    await expect(
      details.getByText(updatedColor, { exact: true }),
    ).toBeVisible();
    await expect(details.getByText("Germany", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit cat profile" }).click();
    await expect(page.getByRole("checkbox", { name: "Traces" })).toBeChecked();
  });

  test("user can add a second photo and make it the primary photo", async ({
    page,
  }) => {
    const locationName = uniqueName("Photo Update Location");
    const catName = uniqueName("Photo Cat");

    await authenticateAsStaff(page);
    await page.goto("/");

    const location = await createLocationViaApi(page, locationName);
    const cat = await createCatViaApi(page, {
      name: catName,
      locationId: location.id,
    });
    await uploadCatPhotoViaApi(page, cat.id, catPhotoPath("cat1.jpg"));

    await page.goto(`/cats/${cat.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();

    // cat1.jpg uploaded via the API is the primary photo.
    await page.getByRole("button", { name: "Gallery" }).click();
    const galleryButton = page.getByRole("button", {
      name: `Open image of ${catName}`,
    });
    await expect(galleryButton).toHaveCount(1);

    // Upload cat2.jpg through the UI; assert the backend accepted it.
    const uploadResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/cats/${cat.id}/photos`) &&
        res.request().method() === "POST",
    );
    await page
      .locator('input[type="file"][accept^="image/"]')
      .setInputFiles(catPhotoPath("cat2.jpg"));
    const uploadResponse = await uploadResponsePromise;
    expect(uploadResponse.status()).toBe(201);
    await expect(galleryButton).toHaveCount(2);

    // The newest photo (cat2.jpg) is second in the gallery; make it primary.
    await galleryButton.nth(1).click();
    await expect(
      page.getByRole("dialog", { name: `Photo of ${catName}` }),
    ).toBeVisible();
    await expect(page.getByText("2 / 2")).toBeVisible();
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    const photoDownloadUrl = await page
      .getByRole("link", { name: "Download" })
      .getAttribute("href");
    expect(photoDownloadUrl).not.toBeNull();
    expect(
      new URL(photoDownloadUrl!).searchParams.get(
        "response-content-disposition",
      ),
    ).toBe('attachment; filename="cat2.jpg"');
    const setPrimaryPhoto = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/photos/`) &&
        response.request().method() === "PUT",
    );
    const refreshPhotos = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/photos`) &&
        response.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Make primary" }).click();
    expect((await setPrimaryPhoto).status()).toBe(200);
    expect((await refreshPhotos).status()).toBe(200);
    await page.getByRole("button", { name: "Close", exact: true }).click();

    // cat2.jpg is now primary: its photo viewer no longer offers "Make primary".
    await galleryButton.nth(0).click();
    await expect(
      page.getByRole("dialog", { name: `Photo of ${catName}` }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Actions", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Make primary" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Close", exact: true }).click();
  });

  test("edit form rejects an empty cat name", async ({ page }) => {
    const locationName = uniqueName("Validation Location");
    const catName = uniqueName("Validation Cat");

    await authenticateAsStaff(page);
    await page.goto("/");

    const location = await createLocationViaApi(page, locationName);
    const cat = await createCatViaApi(page, {
      name: catName,
      locationId: location.id,
    });

    await page.goto(`/cats/${cat.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Edit cat profile" }).click();
    await page.getByLabel("Cat name").fill("");
    await page.getByRole("button", { name: "Save details" }).click();

    await expect(page.getByText("Cat name is required.")).toBeVisible();
  });

  test("user can create, edit, complete, and delete a cat task", async ({
    page,
  }) => {
    const catName = uniqueName("Task Cat");
    const initialComment = uniqueName("Give medication");
    const updatedComment = uniqueName("Give evening medication");
    const { staffTestUser } = getTestEnv();

    await authenticateAsStaff(page);
    const cat = await createCatViaApi(page, { name: catName });
    await page.goto(`/cats/${cat.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: catName }),
    ).toBeVisible();

    await page.getByRole("button", { name: "More sections" }).click();
    await page.getByRole("button", { name: "Reminders" }).click();
    await page
      .getByRole("button", { name: "Add reminder", exact: true })
      .click();
    const taskForm = page
      .locator("form")
      .filter({ has: page.getByLabel("Notification receivers") });
    await taskForm.getByLabel("Comment").fill(initialComment);
    await taskForm.getByLabel("Date").fill("2030-01-02T10:00");
    await taskForm.getByLabel("Notification receivers").selectOption({
      label: staffTestUser.fullName,
    });

    const createTask = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/tasks`) &&
        response.request().method() === "POST",
    );
    await taskForm.getByRole("button", { name: "Save" }).click();
    expect((await createTask).status()).toBe(201);
    await expect(page.getByText(initialComment, { exact: true })).toBeVisible();

    const taskCard = page.locator("li").filter({ hasText: initialComment });
    await taskCard.getByRole("button", { name: "Edit reminder" }).click();
    await taskForm.getByLabel("Comment").fill(updatedComment);
    const updateTask = page.waitForResponse(
      (response) =>
        response.url().includes("/api/cats/tasks/") &&
        response.request().method() === "PATCH",
    );
    await taskForm.getByRole("button", { name: "Save" }).click();
    expect((await updateTask).status()).toBe(200);
    await expect(page.getByText(updatedComment, { exact: true })).toBeVisible();

    const updatedTaskCard = page
      .locator("li")
      .filter({ hasText: updatedComment });
    const completeTask = page.waitForResponse(
      (response) =>
        response.url().includes("/complete") &&
        response.request().method() === "POST",
    );
    await updatedTaskCard
      .getByRole("checkbox", { name: `Complete reminder: ${updatedComment}` })
      .click();
    expect((await completeTask).status()).toBe(201);
    await page.getByRole("button", { name: "Completed", exact: true }).click();
    await expect(
      updatedTaskCard.getByRole("checkbox", {
        name: `Reopen reminder: ${updatedComment}`,
      }),
    ).toBeChecked();

    const deleteTask = page.waitForResponse(
      (response) =>
        response.url().includes("/api/cats/tasks/") &&
        response.request().method() === "DELETE",
    );
    await updatedTaskCard
      .getByRole("button", { name: "Delete reminder" })
      .click();
    expect((await deleteTask).status()).toBe(204);
    await expect(page.getByText(updatedComment, { exact: true })).toHaveCount(
      0,
    );
  });

  test("new reminders preselect the current location's responsible users", async ({
    page,
  }) => {
    const { adminTestUser, staffTestUser } = getTestEnv();
    await loginViaApi(page, adminTestUser.email, adminTestUser.password);
    const usersResponse = await page.request.get(`${BACKEND_URL}/users`);
    expect(usersResponse.status()).toBe(200);
    const users = (await usersResponse.json()) as Array<{
      id: string;
      email: string;
    }>;
    const owners = users.filter((user) =>
      [adminTestUser.email, staffTestUser.email].includes(user.email),
    );
    expect(owners).toHaveLength(2);
    const locationResponse = await page.request.post(
      `${BACKEND_URL}/api/locations`,
      {
        data: {
          name: uniqueName("Reminder Location"),
          ownerIds: owners.map((owner) => owner.id),
        },
      },
    );
    expect(locationResponse.status()).toBe(201);
    const location = (await locationResponse.json()) as { id: string };
    const catName = uniqueName("Reminder defaults cat");
    const cat = await createCatViaApi(page, {
      name: catName,
      locationId: location.id,
    });
    await page.goto(`/cats/${cat.id}`);
    await page.getByRole("button", { name: "More sections" }).click();
    await page.getByRole("button", { name: "Reminders" }).click();
    await page.getByRole("button", { name: "Add reminder" }).click();
    await expect(
      page.getByRole("button", { name: `Remove ${adminTestUser.fullName}` }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Remove ${staffTestUser.fullName}` }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: `Remove ${staffTestUser.fullName}` })
      .click();
    await page.getByLabel("Comment").fill("Check food");
    await page.getByLabel("Date").fill("2030-01-02T10:00");
    const createTask = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/tasks`) &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect((await createTask).status()).toBe(201);
    await expect(
      page.locator("li").filter({ hasText: "Check food" }),
    ).toContainText(adminTestUser.fullName);
    await expect(
      page.locator("li").filter({ hasText: "Check food" }),
    ).not.toContainText(staffTestUser.fullName);
  });

  test("creating an overdue reminder creates a notification for its receiver", async ({
    page,
  }) => {
    const catName = uniqueName("Notification Cat");
    const reminderComment = uniqueName("Overdue notification reminder");
    const { staffTestUser } = getTestEnv();

    await authenticateAsStaff(page);
    const cat = await createCatViaApi(page, { name: catName });
    await page.goto(`/cats/${cat.id}`);
    await page.getByRole("button", { name: "More sections" }).click();
    await page.getByRole("button", { name: "Reminders" }).click();
    await page
      .getByRole("button", { name: "Add reminder", exact: true })
      .click();

    const taskForm = page
      .locator("form")
      .filter({ has: page.getByLabel("Notification receivers") });
    await taskForm.getByLabel("Comment").fill(reminderComment);
    await taskForm.getByLabel("Date").fill("2020-01-02T10:00");
    await taskForm.getByLabel("Notification receivers").selectOption({
      label: staffTestUser.fullName,
    });

    const createTask = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/tasks`) &&
        response.request().method() === "POST",
    );
    await taskForm.getByRole("button", { name: "Save" }).click();
    expect((await createTask).status()).toBe(201);

    // Overdue tasks are processed by the one-second backend scheduler. Opening
    // the center fetches the newly-created notification from the API.
    await page.waitForTimeout(5_000);
    await page.goto("/");
    const notificationList = page.waitForResponse(
      (response) =>
        response.url().includes("/api/notifications") &&
        response.request().method() === "GET",
    );
    await page.getByRole("button", { name: "Notifications" }).click();
    expect((await notificationList).status()).toBe(200);
    await expect(
      page
        .getByRole("dialog", { name: "Notifications" })
        .getByText(reminderComment, { exact: true }),
    ).toBeVisible();
  });

  test("user can create a treatment and record a medication dose", async ({
    page,
  }) => {
    const treatmentName = uniqueName("Antibiotic");
    const treatmentDate = new Date().toISOString().slice(0, 10);

    await authenticateAsStaff(page);
    const cat = await createCatViaApi(page, {
      name: uniqueName("Treatment Cat"),
    });
    await page.goto(`/cats/${cat.id}`);
    await page.getByRole("button", { name: "Treatments" }).click();
    await page
      .getByRole("button", { name: "Add treatment", exact: true })
      .click();
    const treatmentForm = page
      .locator("form")
      .filter({ has: page.getByLabel("Treatment short name") });
    await treatmentForm.getByLabel("Treatment short name").fill(treatmentName);
    await treatmentForm.getByLabel("Treatment start date").fill(treatmentDate);
    await expect(
      treatmentForm.getByRole("option", { name: "Twice daily (am and pm)" }),
    ).toBeAttached();
    await treatmentForm.getByLabel("Doses per day").selectOption("2");
    const createTreatment = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/cats/${cat.id}/treatments`) &&
        response.request().method() === "POST",
    );
    await treatmentForm.getByRole("button", { name: "Save" }).click();
    expect((await createTreatment).status()).toBe(201);
    await expect(page.getByText(`${treatmentName} (am)`)).toBeVisible();
    await expect(page.getByText(`${treatmentName} (pm)`)).toBeVisible();

    const eveningDose = page.getByLabel(
      `${treatmentName} ${treatmentDate} dose 2`,
    );
    await expect(eveningDose).toBeVisible();
    const checkDose = page.waitForResponse(
      (response) =>
        response.url().includes("/administrations") &&
        response.request().method() === "PUT",
    );
    await eveningDose.check();
    expect((await checkDose).status()).toBe(200);
    await expect(eveningDose).toBeChecked();
  });
});

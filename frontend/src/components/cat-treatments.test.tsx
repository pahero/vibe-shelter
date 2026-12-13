import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { catsApi, type CatTreatment } from "@/lib/api";
import { CatTreatments } from "./cat-treatments";

afterEach(() => vi.restoreAllMocks());

it("replaces the edited treatment in each list and restores it on cancel", async () => {
  const date = new Date();
  const day = (offset: number) => {
    const value = new Date(date);
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  };
  const makeTreatment = (
    id: string,
    startDate: string,
    endDate: string | null,
  ): CatTreatment => ({
    id,
    shortName: id,
    instructions: null,
    startDate,
    endDate,
    dosesPerDay: 1,
    createdAt: "",
    updatedAt: "",
    administrations: [],
  });
  vi.spyOn(catsApi, "listTreatments").mockResolvedValue([
    makeTreatment("Current", day(0), null),
    makeTreatment("Future", day(1), null),
    makeTreatment("Previous", day(-2), day(-1)),
  ]);
  render(<CatTreatments catId="cat-1" />);
  const current = await screen.findByText("Current", { selector: "span" });
  const row = current.parentElement!;
  fireEvent.click(within(row).getByRole("button", { name: "Edit treatment" }));
  expect(within(row).getByLabelText("Treatment short name")).toHaveValue(
    "Current",
  );
  expect(within(row).queryByText("Current")).not.toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "Cancel" }));
  expect(within(row).getByText("Current")).toBeVisible();

  const future = screen.getByText("Future", {
    selector: "span",
  }).parentElement!;
  fireEvent.click(
    within(future).getByRole("button", { name: "Edit treatment" }),
  );
  expect(within(future).getByLabelText("Treatment short name")).toHaveValue(
    "Future",
  );
  fireEvent.click(within(future).getByRole("button", { name: "Cancel" }));
  expect(within(future).getByText("Future")).toBeVisible();

  const details = screen
    .getByText("Previous", { selector: "span" })
    .closest("details")!;
  fireEvent.click(details.querySelector("summary")!);
  fireEvent.click(
    within(details).getByRole("button", { name: "Edit treatment" }),
  );
  expect(screen.getByLabelText("Treatment short name")).toHaveValue("Previous");
  expect(
    screen.queryByText("Previous", { selector: "span" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByText("Previous", { selector: "span" })).toBeVisible();
});

import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { catsApi } from "@/lib/api";
import { CatMedicalNotes } from "./cat-medical-notes";

afterEach(() => vi.restoreAllMocks());

it("shows medical notes without mutation controls when read-only", async () => {
  vi.spyOn(catsApi, "listMedicalNotes").mockResolvedValue([
    {
      id: "note",
      date: "2026-01-01",
      comment: "Note",
      createdAt: "",
      updatedAt: "",
    },
  ]);
  render(<CatMedicalNotes catId="cat-1" readOnly />);
  expect(await screen.findByText("Note")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add medical note" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Edit medical note" }),
  ).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Delete medical note" }),
  ).toBeNull();
});

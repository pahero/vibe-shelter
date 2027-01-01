import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { ListCatMedicalNotesHandler } from "./list-cat-medical-notes.handler";

describe("ListCatMedicalNotesHandler", () => {
  it("returns active notes with formatted dates, newest first", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat } = await createCatHealthFixture(tx);
      const base = { catId: cat.id, comment: "Exam notes" };
      const notes = await tx.catMedicalNote.createManyAndReturn({
        data: [
          { ...base, date: new Date("2026-10-15") },
          { ...base, date: new Date("2026-10-17") },
          { ...base, date: new Date("2026-10-18"), deletedAt: new Date() },
        ],
      });
      const visible = [notes[1], notes[0]];
      await expect(
        new ListCatMedicalNotesHandler(tx as PrismaService).handle(
          cat.id,
          cat.isTest,
        ),
      ).resolves.toEqual(
        visible.map(({ id, date, comment, createdAt, updatedAt }) => ({
          id,
          date: date.toISOString().slice(0, 10),
          comment,
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
        })),
      );
    });
  });

  it("rejects a cat from another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat } = await createCatHealthFixture(tx);
      await expect(
        new ListCatMedicalNotesHandler(tx as PrismaService).handle(
          cat.id,
          !cat.isTest,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

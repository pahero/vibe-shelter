import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { UpdateCatMedicalNoteHandler } from "./update-cat-medical-note.handler";

describe("UpdateCatMedicalNoteHandler", () => {
  it.each(["changed", "unchanged", "omitted"] as const)(
    "applies and audits the %s note fields independently",
    async (scenario) => {
      await runInTestTransaction(async (tx) => {
        const { cat, actor } = await createCatHealthFixture(tx);
        const original = {
          date: new Date("2026-10-15"),
          comment: "Exam notes",
        };
        const note = await tx.catMedicalNote.create({
          data: { ...original, catId: cat.id },
        });
        const changed = { date: new Date("2026-10-20"), comment: "Follow-up" };
        const payload = { changed, unchanged: original, omitted: {} }[scenario];
        await expect(
          new UpdateCatMedicalNoteHandler(tx as PrismaService).handle(
            note.id,
            payload,
            actor.id,
            cat.isTest,
          ),
        ).resolves.toEqual({ id: note.id });
        const saved = await tx.catMedicalNote.findUniqueOrThrow({
          where: { id: note.id },
        });
        expect(saved).toMatchObject({ ...original, ...payload });
        expect(saved.concurrencyToken).not.toBe(note.concurrencyToken);
        const audit = await tx.auditEvent.findMany({
          where: {
            medicalNoteId: note.id,
            actorUserId: actor.id,
            catId: cat.id,
          },
        });
        if (scenario === "changed") {
          expect(audit).toHaveLength(2);
          expect(audit).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteDateChanged,
                oldValue: "2026-10-15",
                newValue: "2026-10-20",
              }),
              expect.objectContaining({
                eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteCommentChanged,
                oldValue: "Exam notes",
                newValue: "Follow-up",
              }),
            ]),
          );
        } else {
          expect(audit).toEqual([]);
        }
      });
    },
  );

  it("rejects a missing note", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new UpdateCatMedicalNoteHandler(tx as PrismaService).handle(
          "missing",
          {},
          "actor",
          true,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

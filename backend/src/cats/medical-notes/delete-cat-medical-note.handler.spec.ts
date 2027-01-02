import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { DeleteCatMedicalNoteHandler } from "./delete-cat-medical-note.handler";

describe("DeleteCatMedicalNoteHandler", () => {
  it("soft deletes the note, changes its token, and writes a lifecycle audit", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      const note = await tx.catMedicalNote.create({
        data: {
          catId: cat.id,
          date: new Date("2026-10-15"),
          comment: "Exam notes",
        },
      });
      await new DeleteCatMedicalNoteHandler(tx as PrismaService).handle(
        note.id,
        actor.id,
        cat.isTest,
      );
      const deleted = await tx.catMedicalNote.findUniqueOrThrow({
        where: { id: note.id },
      });
      expect(deleted.deletedAt).toBeInstanceOf(Date);
      expect(deleted.concurrencyToken).not.toBe(note.concurrencyToken);
      await expect(
        tx.auditEvent.findMany({ where: { medicalNoteId: note.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteDeleted,
          catId: cat.id,
          actorUserId: actor.id,
          oldValue: null,
          newValue: null,
        }),
      ]);
    });
  });

  it("rejects a missing note", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteCatMedicalNoteHandler(tx as PrismaService).handle(
          "missing",
          "actor",
          true,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

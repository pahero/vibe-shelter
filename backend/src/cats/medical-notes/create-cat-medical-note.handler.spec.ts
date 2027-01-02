import { ConflictException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { CreateCatMedicalNoteHandler } from "./create-cat-medical-note.handler";

const payload = { date: new Date("2026-10-15"), comment: "Exam notes" };

describe("CreateCatMedicalNoteHandler", () => {
  it("stores the note and writes a value-free creation audit", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      const { id } = await new CreateCatMedicalNoteHandler(
        tx as PrismaService,
      ).handle(cat.id, payload, actor.id, cat.isTest);
      await expect(
        tx.catMedicalNote.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({
        ...payload,
        catId: cat.id,
        createdByUserId: actor.id,
      });
      await expect(
        tx.auditEvent.findMany({ where: { medicalNoteId: id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteCreated,
          catId: cat.id,
          actorUserId: actor.id,
          oldValue: null,
          newValue: null,
        }),
      ]);
    });
  });

  it("rejects a cat from another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      await expect(
        new CreateCatMedicalNoteHandler(tx as PrismaService).handle(
          cat.id,
          payload,
          actor.id,
          !cat.isTest,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("rejects another active note for the same date and author", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      await tx.catMedicalNote.create({
        data: { ...payload, catId: cat.id, createdByUserId: actor.id },
      });
      await expect(
        new CreateCatMedicalNoteHandler(tx as PrismaService).handle(
          cat.id,
          payload,
          actor.id,
          cat.isTest,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  it.each([payload.comment, "Earlier comment"])(
    "restores a deleted note and audits a comment change only when needed (%s)",
    async (originalComment) => {
      await runInTestTransaction(async (tx) => {
        const { cat, actor } = await createCatHealthFixture(tx);
        const note = await tx.catMedicalNote.create({
          data: {
            ...payload,
            comment: originalComment,
            catId: cat.id,
            createdByUserId: actor.id,
            deletedAt: new Date(),
          },
        });
        await expect(
          new CreateCatMedicalNoteHandler(tx as PrismaService).handle(
            cat.id,
            payload,
            actor.id,
            cat.isTest,
          ),
        ).resolves.toEqual({ id: note.id });
        const restored = await tx.catMedicalNote.findUniqueOrThrow({
          where: { id: note.id },
        });
        expect(restored).toMatchObject({
          comment: payload.comment,
          deletedAt: null,
        });
        expect(restored.concurrencyToken).not.toBe(note.concurrencyToken);
        const audit = await tx.auditEvent.findMany({
          where: { medicalNoteId: note.id },
        });
        expect(audit).toContainEqual(
          expect.objectContaining({
            eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteRestored,
            oldValue: null,
            newValue: null,
          }),
        );
        if (originalComment !== payload.comment) {
          expect(audit).toContainEqual(
            expect.objectContaining({
              eventType: CAT_AUDIT_EVENT_TYPES.medicalNoteCommentChanged,
              oldValue: originalComment,
              newValue: payload.comment,
            }),
          );
        }
        expect(audit).toHaveLength(originalComment === payload.comment ? 1 : 2);
      });
    },
  );
});

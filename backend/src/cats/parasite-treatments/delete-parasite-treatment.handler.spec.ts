import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { DeleteParasiteTreatmentHandler } from "./delete-parasite-treatment.handler";

describe("DeleteParasiteTreatmentHandler", () => {
  it("soft deletes the treatment and records the actor and deletion audit", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      const treatment = await tx.parasiteTreatment.create({
        data: {
          catId: cat.id,
          type: "DEWORMING",
          date: new Date("2026-10-15"),
          productName: "Dewormer",
        },
      });
      await new DeleteParasiteTreatmentHandler(tx as PrismaService).handle(
        treatment.id,
        actor.id,
        cat.isTest,
      );
      const deleted = await tx.parasiteTreatment.findUniqueOrThrow({
        where: { id: treatment.id },
      });
      expect(deleted).toMatchObject({
        deletedAt: expect.any(Date),
        updatedByUserId: actor.id,
      });
      expect(deleted.concurrencyToken).not.toBe(treatment.concurrencyToken);
      await expect(
        tx.auditEvent.findMany({
          where: { parasiteTreatmentId: treatment.id },
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: CAT_AUDIT_EVENT_TYPES.parasiteTreatmentDeleted,
          actorUserId: actor.id,
          catId: cat.id,
          isTest: true,
          oldValue: null,
          newValue: null,
        }),
      ]);
    });
  });

  it("rejects a missing treatment", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteParasiteTreatmentHandler(tx as PrismaService).handle(
          "missing",
          "actor",
          true,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

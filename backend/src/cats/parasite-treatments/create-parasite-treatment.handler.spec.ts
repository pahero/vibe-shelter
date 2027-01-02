import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { CreateParasiteTreatmentHandler } from "./create-parasite-treatment.handler";

const payload = {
  type: "DEWORMING" as const,
  date: new Date("2026-10-15"),
  nextDueDate: new Date("2026-11-15"),
  productName: "Dewormer",
};

describe("CreateParasiteTreatmentHandler", () => {
  it("writes the treatment, advances the cat version, and audits creation", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      const { id } = await new CreateParasiteTreatmentHandler(
        tx as PrismaService,
      ).handle(cat.id, payload, actor.id, cat.isTest);
      await expect(
        tx.parasiteTreatment.findUniqueOrThrow({ where: { id } }),
      ).resolves.toMatchObject({
        ...payload,
        catId: cat.id,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
      });
      await expect(
        tx.cat.findUniqueOrThrow({ where: { id: cat.id } }),
      ).resolves.toMatchObject({ version: cat.version + 1 });
      await expect(
        tx.auditEvent.findMany({ where: { parasiteTreatmentId: id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: CAT_AUDIT_EVENT_TYPES.parasiteTreatmentCreated,
          catId: cat.id,
          actorUserId: actor.id,
          isTest: true,
          oldValue: null,
          newValue: null,
        }),
      ]);
    });
  });

  it("rejects a deleted cat", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat, actor } = await createCatHealthFixture(tx);
      await tx.cat.update({
        where: { id: cat.id },
        data: { deletedAt: new Date(), concurrencyToken: crypto.randomUUID() },
      });
      await expect(
        new CreateParasiteTreatmentHandler(tx as PrismaService).handle(
          cat.id,
          payload,
          actor.id,
          cat.isTest,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { UpdateParasiteTreatmentHandler } from "./update-parasite-treatment.handler";

const original = {
  type: "DEWORMING" as const,
  date: new Date("2026-10-15"),
  productName: "Dewormer",
};
const due = new Date("2026-11-15");

describe("UpdateParasiteTreatmentHandler", () => {
  it.each([
    [null, due],
    [due, null],
  ])(
    "audits nullable due date changes from %s to %s along with the other edited fields",
    async (before, after) => {
      await runInTestTransaction(async (tx) => {
        const { cat, actor } = await createCatHealthFixture(tx);
        const treatment = await tx.parasiteTreatment.create({
          data: { ...original, catId: cat.id, nextDueDate: before },
        });
        const payload = {
          type: "COMBINED" as const,
          date: new Date("2026-10-16"),
          nextDueDate: after,
          productName: "Combined treatment",
        };
        await expect(
          new UpdateParasiteTreatmentHandler(tx as PrismaService).handle(
            treatment.id,
            payload,
            actor.id,
            cat.isTest,
          ),
        ).resolves.toEqual({ id: treatment.id });
        const saved = await tx.parasiteTreatment.findUniqueOrThrow({
          where: { id: treatment.id },
        });
        expect(saved).toMatchObject({ ...payload, updatedByUserId: actor.id });
        expect(saved.concurrencyToken).not.toBe(treatment.concurrencyToken);
        const audit = await tx.auditEvent.findMany({
          where: {
            parasiteTreatmentId: treatment.id,
            actorUserId: actor.id,
            catId: cat.id,
            isTest: true,
          },
        });
        expect(audit).toHaveLength(4);
        expect(audit).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              eventType: CAT_AUDIT_EVENT_TYPES.parasiteTreatmentTypeChanged,
              oldValue: "DEWORMING",
              newValue: "COMBINED",
            }),
            expect.objectContaining({
              eventType: CAT_AUDIT_EVENT_TYPES.parasiteTreatmentDateChanged,
              oldValue: "2026-10-15",
              newValue: "2026-10-16",
            }),
            expect.objectContaining({
              eventType:
                CAT_AUDIT_EVENT_TYPES.parasiteTreatmentNextDueDateChanged,
              oldValue: before ? "2026-11-15" : "Not set",
              newValue: after ? "2026-11-15" : "Not set",
            }),
            expect.objectContaining({
              eventType: CAT_AUDIT_EVENT_TYPES.productNameChanged,
              oldValue: "Dewormer",
              newValue: "Combined treatment",
            }),
          ]),
        );
      });
    },
  );

  it.each([{}, { ...original, nextDueDate: null }])(
    "does not audit unchanged or omitted fields (%#)",
    async (payload) => {
      await runInTestTransaction(async (tx) => {
        const { cat, actor } = await createCatHealthFixture(tx);
        const treatment = await tx.parasiteTreatment.create({
          data: { ...original, catId: cat.id },
        });
        await expect(
          new UpdateParasiteTreatmentHandler(tx as PrismaService).handle(
            treatment.id,
            payload,
            actor.id,
            cat.isTest,
          ),
        ).resolves.toEqual({ id: treatment.id });
        expect(
          await tx.auditEvent.count({
            where: { parasiteTreatmentId: treatment.id },
          }),
        ).toBe(0);
      });
    },
  );

  it("rejects a missing treatment", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new UpdateParasiteTreatmentHandler(tx as PrismaService).handle(
          "missing",
          {},
          "actor",
          true,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

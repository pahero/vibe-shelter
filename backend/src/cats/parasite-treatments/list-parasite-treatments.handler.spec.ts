import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { createCatHealthFixture } from "../../test-utils/cat-health-fixture";
import { runInTestTransaction } from "../../test-utils/test-db";
import { ListParasiteTreatmentsHandler } from "./list-parasite-treatments.handler";

describe("ListParasiteTreatmentsHandler", () => {
  it("returns active treatments newest first, including absent due dates", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat } = await createCatHealthFixture(tx);
      const base = {
        catId: cat.id,
        type: "DEWORMING" as const,
        productName: "Dewormer",
      };
      const old = await tx.parasiteTreatment.create({
        data: { ...base, date: new Date("2026-10-15") },
      });
      const recent = await tx.parasiteTreatment.create({
        data: {
          ...base,
          date: new Date("2026-10-16"),
          nextDueDate: new Date("2026-11-16"),
        },
      });
      await tx.parasiteTreatment.create({
        data: { ...base, date: new Date("2026-10-17"), deletedAt: new Date() },
      });
      await expect(
        new ListParasiteTreatmentsHandler(tx as PrismaService).handle(
          cat.id,
          cat.isTest,
        ),
      ).resolves.toEqual([
        {
          id: recent.id,
          type: base.type,
          date: "2026-10-16",
          nextDueDate: "2026-11-16",
          productName: base.productName,
          createdAt: recent.createdAt.toISOString(),
          updatedAt: recent.updatedAt.toISOString(),
        },
        {
          id: old.id,
          type: base.type,
          date: "2026-10-15",
          nextDueDate: null,
          productName: base.productName,
          createdAt: old.createdAt.toISOString(),
          updatedAt: old.updatedAt.toISOString(),
        },
      ]);
    });
  });

  it("rejects a cat from another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const { cat } = await createCatHealthFixture(tx);
      await expect(
        new ListParasiteTreatmentsHandler(tx as PrismaService).handle(
          cat.id,
          !cat.isTest,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

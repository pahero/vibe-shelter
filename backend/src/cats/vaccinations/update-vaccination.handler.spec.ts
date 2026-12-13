import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { UpdateVaccinationHandler } from "./update-vaccination.handler";

describe("UpdateVaccinationHandler", () => {
  it("replaces the reminder when the due date changes", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { fullName: "User", email: `${crypto.randomUUID()}@example.com` },
      });
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const vaccination = await tx.vaccination.create({
        data: {
          catId: cat.id,
          type: "CORE",
          date: new Date("2026-01-01"),
          nextDueDate: new Date("2027-01-02"),
          vaccineName: "Core",
        },
      });
      const old = await tx.catTask.create({
        data: {
          catId: cat.id,
          vaccinationId: vaccination.id,
          comment: "Old",
          dueDate: new Date("2026-12-31T09:00:00Z"),
          receivers: { create: { userId: user.id } },
        },
      });
      await new UpdateVaccinationHandler(tx as PrismaService).handle(
        vaccination.id,
        {
          nextDueDate: new Date("2027-02-02"),
          reminderDueAt: new Date("2027-01-31T07:00:00Z"),
        },
        user.id,
        false,
      );
      expect(
        (await tx.catTask.findUniqueOrThrow({ where: { id: old.id } }))
          .deletedAt,
      ).not.toBeNull();
      const active = await tx.catTask.findMany({
        where: { vaccinationId: vaccination.id, deletedAt: null },
        include: { receivers: true },
      });
      expect(active).toHaveLength(1);
      expect(
        (await tx.cat.findUniqueOrThrow({ where: { id: cat.id } })).version,
      ).toBe(1);
      expect(active[0].dueDate).toEqual(new Date("2027-01-31T07:00:00Z"));
      expect(active[0].receivers.map(({ userId }) => userId)).toEqual([
        user.id,
      ]);
    });
  });

  it("removes the linked reminder when the due date is cleared", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { fullName: "User", email: `${crypto.randomUUID()}@example.com` },
      });
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const vaccination = await tx.vaccination.create({
        data: {
          catId: cat.id,
          type: "CORE",
          date: new Date("2026-01-01"),
          nextDueDate: new Date("2027-01-02"),
          vaccineName: "Core",
        },
      });
      const task = await tx.catTask.create({
        data: {
          catId: cat.id,
          vaccinationId: vaccination.id,
          comment: "Reminder",
          dueDate: new Date(),
          receivers: { create: { userId: user.id } },
        },
      });
      await new UpdateVaccinationHandler(tx as PrismaService).handle(
        vaccination.id,
        { nextDueDate: null },
        user.id,
        false,
      );
      expect(
        (await tx.catTask.findUniqueOrThrow({ where: { id: task.id } }))
          .deletedAt,
      ).not.toBeNull();
    });
  });
});

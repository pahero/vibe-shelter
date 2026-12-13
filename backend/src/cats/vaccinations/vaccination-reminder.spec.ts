import { runInTestTransaction } from "../../test-utils/test-db";
import {
  createVaccinationReminder,
  removeVaccinationReminders,
} from "./vaccination-reminder";

describe("vaccination reminder helpers", () => {
  it("creates a linked task, receiver, and creation audit", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const user = await tx.user.create({
        data: { fullName: "User", email: `${crypto.randomUUID()}@example.com` },
      });
      const vaccination = await tx.vaccination.create({
        data: {
          catId: cat.id,
          type: "CORE",
          date: new Date("2026-01-01"),
          vaccineName: "Core",
        },
      });
      const dueDate = new Date("2027-01-01T09:00:00Z");
      await createVaccinationReminder(
        tx,
        cat.id,
        vaccination.id,
        "Core",
        dueDate,
        user.id,
        false,
      );
      const task = await tx.catTask.findFirstOrThrow({
        where: { vaccinationId: vaccination.id },
        include: { receivers: true },
      });
      expect(task).toMatchObject({
        catId: cat.id,
        dueDate,
        comment: "Vaccination due: Core",
      });
      expect(task.receivers.map(({ userId }) => userId)).toEqual([user.id]);
      expect(
        await tx.auditEvent.count({
          where: { taskId: task.id, eventType: "task_created" },
        }),
      ).toBe(1);
    });
  });

  it("soft-deletes linked tasks, receivers, and notifications and audits removal", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const user = await tx.user.create({
        data: { fullName: "User", email: `${crypto.randomUUID()}@example.com` },
      });
      const vaccination = await tx.vaccination.create({
        data: {
          catId: cat.id,
          type: "CORE",
          date: new Date("2026-01-01"),
          vaccineName: "Core",
        },
      });
      const task = await tx.catTask.create({
        data: {
          catId: cat.id,
          vaccinationId: vaccination.id,
          dueDate: new Date(),
          comment: "Reminder",
          receivers: { create: { userId: user.id } },
          notifications: { create: { userId: user.id } },
        },
      });
      await removeVaccinationReminders(tx, vaccination.id, user.id, false);
      expect(
        (await tx.catTask.findUniqueOrThrow({ where: { id: task.id } }))
          .deletedAt,
      ).not.toBeNull();
      expect(
        (
          await tx.catTaskReceiver.findFirstOrThrow({
            where: { taskId: task.id },
          })
        ).deletedAt,
      ).not.toBeNull();
      expect(
        (
          await tx.taskNotification.findFirstOrThrow({
            where: { taskId: task.id },
          })
        ).deletedAt,
      ).not.toBeNull();
      expect(
        await tx.auditEvent.count({
          where: { taskId: task.id, eventType: "task_deleted" },
        }),
      ).toBe(1);
    });
  });
});

import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CompleteCatTaskHandler } from "./complete-cat-task.handler";

describe("CompleteCatTaskHandler", () => {
  it.each(["ADMIN", "OWNER"] as const)(
    "allows %s to complete another user's task",
    async (role) => {
      await runInTestTransaction(async (db) => {
        const actor = await db.user.create({
          data: {
            fullName: "Admin",
            email: `${crypto.randomUUID()}@example.com`,
            role,
          },
        });
        const cat = await db.cat.create({
          data: {
            name: "Cat",
            currentLocation: { create: { name: "Location" } },
          },
        });
        const task = await db.catTask.create({
          data: { catId: cat.id, comment: "Task", dueDate: new Date() },
        });
        await expect(
          new CompleteCatTaskHandler(db as PrismaService).handle(
            task.id,
            actor.id,
            false,
            role,
          ),
        ).resolves.toEqual({ id: task.id });
        expect(
          await db.catTask.findUniqueOrThrow({ where: { id: task.id } }),
        ).toMatchObject({
          completedByUserId: actor.id,
          completedAt: expect.any(Date),
        });
        expect(
          await db.auditEvent.findFirstOrThrow({
            where: { taskId: task.id, eventType: "task_completed" },
          }),
        ).toMatchObject({ actorUserId: actor.id });
      });
    },
  );
  it("rejects a missing task", async () => {
    await runInTestTransaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-user@example.com`,
        },
      });
      const handler = new CompleteCatTaskHandler(transaction as PrismaService);
      await expect(
        handler.handle("missing", user.id, false, "STAFF"),
      ).rejects.toThrow("Task not found");
    });
  });

  it("rejects a completed task", async () => {
    await runInTestTransaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-user@example.com`,
        },
      });
      const cat = await transaction.cat.create({
        data: {
          currentLocation: { create: { name: "Fixture location" } },
          name: `Cat ${Date.now()}`,
        },
      });
      const task = await transaction.catTask.create({
        data: {
          catId: cat.id,
          comment: "Done",
          dueDate: new Date(),
          completedAt: new Date(),
        },
      });
      const handler = new CompleteCatTaskHandler(transaction as PrismaService);
      await expect(
        handler.handle(task.id, user.id, false, "STAFF"),
      ).rejects.toThrow("already completed");
    });
  });

  it("rejects a user who is not a receiver", async () => {
    await runInTestTransaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-user@example.com`,
        },
      });
      const cat = await transaction.cat.create({
        data: {
          currentLocation: { create: { name: "Fixture location" } },
          name: `Cat ${Date.now()}`,
        },
      });
      const task = await transaction.catTask.create({
        data: { catId: cat.id, comment: "Open", dueDate: new Date() },
      });
      const handler = new CompleteCatTaskHandler(transaction as PrismaService);
      await expect(
        handler.handle(task.id, user.id, false, "STAFF"),
      ).rejects.toThrow("Task receiver not found");
    });
  });

  it("allows a receiver to complete a task and audits the action", async () => {
    await runInTestTransaction(async (transaction) => {
      const receiver = await transaction.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-receiver@example.com`,
        },
      });
      const cat = await transaction.cat.create({
        data: {
          currentLocation: { create: { name: "Fixture location" } },
          name: `Cat ${Date.now()}`,
        },
      });
      const task = await transaction.catTask.create({
        data: { catId: cat.id, comment: "Complete", dueDate: new Date() },
      });
      await transaction.catTaskReceiver.create({
        data: { taskId: task.id, userId: receiver.id },
      });
      await transaction.taskNotification.create({
        data: { taskId: task.id, userId: receiver.id },
      });
      const handler = new CompleteCatTaskHandler(transaction as PrismaService);

      await expect(
        handler.handle(task.id, receiver.id, false, "STAFF"),
      ).resolves.toEqual({ id: task.id });
      await expect(
        transaction.catTask.findUniqueOrThrow({ where: { id: task.id } }),
      ).resolves.toMatchObject({
        completedAt: expect.any(Date),
        completedByUserId: receiver.id,
      });
      await expect(
        transaction.auditEvent.findFirstOrThrow({
          where: { catId: cat.id, eventType: "task_completed" },
        }),
      ).resolves.toMatchObject({ actorUserId: receiver.id });
      await expect(
        transaction.taskNotification.count({
          where: { taskId: task.id, deletedAt: null },
        }),
      ).resolves.toBe(0);
      await expect(
        transaction.taskNotification.findFirstOrThrow({
          where: { taskId: task.id },
        }),
      ).resolves.toMatchObject({ deletedAt: expect.any(Date), version: 1 });
    });
  });
});

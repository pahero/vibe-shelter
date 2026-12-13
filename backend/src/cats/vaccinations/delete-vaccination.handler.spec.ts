import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { DeleteVaccinationHandler } from "./delete-vaccination.handler";

describe("DeleteVaccinationHandler", () => {
  it("removes the linked reminder when the vaccination is deleted", async () => {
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
      await new DeleteVaccinationHandler(tx as PrismaService).handle(
        vaccination.id,
        user.id,
        false,
      );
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
        await tx.auditEvent.count({
          where: { taskId: task.id, eventType: "task_deleted" },
        }),
      ).toBe(1);
    });
  });
});

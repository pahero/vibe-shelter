import { NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";

export async function removeVaccinationReminders(
  tx: Prisma.TransactionClient,
  vaccinationId: string,
  actorUserId: string,
  isTest: boolean,
) {
  const tasks = await tx.catTask.findMany({
    where: { vaccinationId, deletedAt: null },
    select: { id: true, catId: true },
  });
  for (const task of tasks) {
    const deletedAt = new Date();
    await tx.catTask.update({
      where: { id: task.id },
      data: { deletedAt, concurrencyToken: crypto.randomUUID() },
    });
    await tx.catTaskReceiver.updateMany({
      where: { taskId: task.id, deletedAt: null },
      data: { deletedAt, version: { increment: 1 } },
    });
    await tx.taskNotification.updateMany({
      where: { taskId: task.id, deletedAt: null },
      data: { deletedAt, version: { increment: 1 } },
    });
    await tx.auditEvent.create({
      data: {
        catId: task.catId,
        taskId: task.id,
        actorUserId,
        isTest,
        eventType: CAT_AUDIT_EVENT_TYPES.taskDeleted,
      },
    });
  }
}

export async function createVaccinationReminder(
  tx: Prisma.TransactionClient,
  catId: string,
  vaccinationId: string,
  vaccineName: string,
  dueDate: Date,
  actorUserId: string,
  isTest: boolean,
) {
  const user = await tx.user.updateMany({
    where: { id: actorUserId, isTest, deletedAt: null },
    data: { version: { increment: 1 } },
  });
  if (user.count !== 1) throw new NotFoundException("User not found");
  const task = await tx.catTask.create({
    data: {
      catId,
      vaccinationId,
      dueDate,
      comment: `Vaccination due: ${vaccineName}`,
      receivers: { create: { userId: actorUserId } },
    },
  });
  await tx.auditEvent.create({
    data: {
      catId,
      taskId: task.id,
      actorUserId,
      isTest,
      eventType: CAT_AUDIT_EVENT_TYPES.taskCreated,
    },
  });
}

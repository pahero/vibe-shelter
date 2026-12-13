import { Injectable, NotFoundException } from "@nestjs/common";
import { runInNewTransaction } from "../../database/helpers";
import { PrismaService } from "../../database/prisma.service";
import { CAT_AUDIT_EVENT_TYPES } from "../cat-audit-event-types";
import { VaccinationPayload } from "./vaccination.dto";
import { createVaccinationReminder } from "./vaccination-reminder";

@Injectable()
export class CreateVaccinationHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle(
    catId: string,
    payload: VaccinationPayload,
    actorUserId: string,
    isTest: boolean,
  ): Promise<{ id: string }> {
    return runInNewTransaction(this.prisma, async (transaction) => {
      const { reminderDueAt, ...vaccinationPayload } = payload;
      const cat = await transaction.cat.findFirst({
        where: { id: catId, isTest, deletedAt: null },
        select: { id: true, version: true },
      });
      if (!cat) throw new NotFoundException("Cat not found");
      const versionUpdated = await transaction.cat.updateMany({
        where: { id: cat.id, version: cat.version, deletedAt: null },
        data: { version: { increment: 1 } },
      });
      if (versionUpdated.count !== 1)
        throw new NotFoundException("Cat not found");
      const vaccination = await transaction.vaccination.create({
        data: {
          catId,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
          ...vaccinationPayload,
        },
        select: { id: true },
      });
      if (payload.nextDueDate && reminderDueAt)
        await createVaccinationReminder(
          transaction,
          catId,
          vaccination.id,
          payload.vaccineName,
          reminderDueAt,
          actorUserId,
          isTest,
        );
      await transaction.auditEvent.create({
        data: {
          catId,
          vaccinationId: vaccination.id,
          actorUserId,
          isTest,
          eventType: CAT_AUDIT_EVENT_TYPES.vaccinationCreated,
        },
      });
      return { id: vaccination.id };
    });
  }
}

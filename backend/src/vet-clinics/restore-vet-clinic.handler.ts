import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class RestoreVetClinicHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(command: { id: string; isTest: boolean; actorUserId: string }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const result = await tx.vetClinic.updateMany({
        where: {
          id: command.id,
          isTest: command.isTest,
          deletedAt: { not: null },
        },
        data: { deletedAt: null, version: { increment: 1 } },
      });
      if (result.count !== 1)
        throw new NotFoundException("Deleted vet clinic not found");
      await tx.auditEvent.create({
        data: {
          vetClinicId: command.id,
          actorUserId: command.actorUserId,
          isTest: command.isTest,
          eventType: "vet_clinic_restored",
        },
      });
      return { id: command.id };
    });
  }
}

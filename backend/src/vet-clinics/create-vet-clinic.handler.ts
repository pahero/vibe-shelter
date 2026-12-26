import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class CreateVetClinicHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(command: {
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    isTest: boolean;
    actorUserId: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const clinic = await tx.vetClinic.create({
        data: {
          name: command.name,
          email: command.email,
          phone: command.phone,
          address: command.address,
          isTest: command.isTest,
        },
      });
      await tx.auditEvent.create({
        data: {
          vetClinicId: clinic.id,
          actorUserId: command.actorUserId,
          isTest: command.isTest,
          eventType: "vet_clinic_created",
        },
      });
      return { id: clinic.id };
    });
  }
}

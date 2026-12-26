import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class UpdateVetClinicHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(command: {
    id: string;
    name?: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    isTest: boolean;
    actorUserId: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const existing = await tx.vetClinic.findFirst({
        where: { id: command.id, isTest: command.isTest, deletedAt: null },
      });
      if (!existing) throw new NotFoundException("Vet clinic not found");
      const result = await tx.vetClinic.updateMany({
        where: {
          id: existing.id,
          version: existing.version,
          isTest: command.isTest,
          deletedAt: null,
        },
        data: {
          name: command.name,
          email: command.email,
          phone: command.phone,
          address: command.address,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new BadRequestException("Vet clinic changed concurrently");
      const events = (["name", "email", "phone", "address"] as const)
        .filter(
          (field) =>
            command[field] !== undefined && command[field] !== existing[field],
        )
        .map((field) => ({
          eventType: `vet_clinic_${field}_changed`,
          oldValue: existing[field] ?? "",
          newValue: command[field] ?? "",
        }));
      if (events.length)
        await tx.auditEvent.createMany({
          data: events.map((event) => ({
            ...event,
            vetClinicId: existing.id,
            actorUserId: command.actorUserId,
            isTest: command.isTest,
          })),
        });
      return { id: existing.id };
    });
  }
}

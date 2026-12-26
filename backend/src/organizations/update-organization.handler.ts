import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class UpdateOrganizationHandler {
  constructor(private readonly prisma: PrismaService) {}

  handle(command: {
    id: string;
    name?: string;
    responsibleUserId?: string;
    isTest: boolean;
    actorUserId: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const existing = await tx.organization.findFirst({
        where: { id: command.id, isTest: command.isTest, deletedAt: null },
        include: { responsibleUser: { select: { fullName: true } } },
      });
      if (!existing) throw new NotFoundException("Organization not found");
      let responsibleName = existing.responsibleUser.fullName;
      if (
        command.responsibleUserId !== undefined &&
        command.responsibleUserId !== existing.responsibleUserId
      ) {
        const updated = await tx.user.updateMany({
          where: {
            id: command.responsibleUserId,
            isTest: command.isTest,
            deletedAt: null,
            status: "ACTIVE",
          },
          data: { version: { increment: 1 } },
        });
        if (updated.count !== 1)
          throw new BadRequestException("Responsible user is unavailable");
        const responsible = await tx.user.findUniqueOrThrow({
          where: { id: command.responsibleUserId },
          select: { fullName: true },
        });
        responsibleName = responsible.fullName;
      }
      const result = await tx.organization.updateMany({
        where: {
          id: existing.id,
          version: existing.version,
          deletedAt: null,
          isTest: command.isTest,
        },
        data: {
          name: command.name,
          responsibleUserId: command.responsibleUserId,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new BadRequestException("Organization changed concurrently");
      const events = [];
      if (command.name !== undefined && command.name !== existing.name) {
        events.push({
          eventType: "organization_name_changed",
          oldValue: existing.name,
          newValue: command.name,
          relatedUserId: null,
        });
      }
      if (
        command.responsibleUserId !== undefined &&
        command.responsibleUserId !== existing.responsibleUserId
      ) {
        events.push({
          eventType: "organization_responsible_user_changed",
          oldValue: existing.responsibleUser.fullName,
          newValue: responsibleName,
          relatedUserId: command.responsibleUserId,
        });
        events.push({
          eventType: "user_organization_removed",
          oldValue: existing.name,
          newValue: "",
          relatedUserId: existing.responsibleUserId,
        });
        events.push({
          eventType: "user_organization_added",
          oldValue: "",
          newValue: command.name ?? existing.name,
          relatedUserId: command.responsibleUserId,
        });
      }
      if (events.length)
        await tx.auditEvent.createMany({
          data: events.map((event) => ({
            ...event,
            organizationId: existing.id,
            actorUserId: command.actorUserId,
            isTest: command.isTest,
          })),
        });
      return { id: existing.id };
    });
  }
}

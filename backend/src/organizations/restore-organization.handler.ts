import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class RestoreOrganizationHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(command: {
    id: string;
    isTest: boolean;
    actorUserId: string;
    responsibleUserId?: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const existing = await tx.organization.findFirst({
        where: {
          id: command.id,
          isTest: command.isTest,
          deletedAt: { not: null },
        },
        include: { responsibleUser: { select: { fullName: true } } },
      });
      if (!existing)
        throw new NotFoundException("Deleted organization not found");
      const user = await tx.user.updateMany({
        where: {
          id: command.responsibleUserId ?? existing.responsibleUserId,
          isTest: command.isTest,
          deletedAt: null,
          status: "ACTIVE",
        },
        data: { version: { increment: 1 } },
      });
      if (user.count !== 1)
        throw new BadRequestException("Responsible user is unavailable");
      const result = await tx.organization.updateMany({
        where: {
          id: existing.id,
          isTest: command.isTest,
          version: existing.version,
          deletedAt: { not: null },
        },
        data: {
          deletedAt: null,
          responsibleUserId: command.responsibleUserId,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new BadRequestException("Organization changed concurrently");
      if (
        command.responsibleUserId &&
        command.responsibleUserId !== existing.responsibleUserId
      ) {
        const replacement = await tx.user.findUniqueOrThrow({
          where: { id: command.responsibleUserId },
          select: { fullName: true },
        });
        await tx.auditEvent.create({
          data: {
            organizationId: existing.id,
            relatedUserId: command.responsibleUserId,
            actorUserId: command.actorUserId,
            isTest: command.isTest,
            eventType: "organization_responsible_user_changed",
            oldValue: existing.responsibleUser.fullName,
            newValue: replacement.fullName,
          },
        });
        await tx.auditEvent.createMany({
          data: [
            {
              organizationId: existing.id,
              relatedUserId: existing.responsibleUserId,
              actorUserId: command.actorUserId,
              isTest: command.isTest,
              eventType: "user_organization_removed",
              oldValue: existing.name,
              newValue: "",
            },
            {
              organizationId: existing.id,
              relatedUserId: command.responsibleUserId,
              actorUserId: command.actorUserId,
              isTest: command.isTest,
              eventType: "user_organization_added",
              oldValue: "",
              newValue: existing.name,
            },
          ],
        });
      }
      await tx.auditEvent.create({
        data: {
          organizationId: existing.id,
          actorUserId: command.actorUserId,
          isTest: command.isTest,
          eventType: "organization_restored",
        },
      });
      return { id: existing.id };
    });
  }
}

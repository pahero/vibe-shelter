import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class CreateOrganizationHandler {
  constructor(private readonly prisma: PrismaService) {}

  handle(command: {
    name: string;
    responsibleUserId: string;
    isTest: boolean;
    actorUserId: string;
  }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const user = await tx.user.updateMany({
        where: {
          id: command.responsibleUserId,
          isTest: command.isTest,
          deletedAt: null,
          status: "ACTIVE",
        },
        data: { version: { increment: 1 } },
      });
      if (user.count !== 1)
        throw new BadRequestException("Responsible user is unavailable");
      const organization = await tx.organization.create({
        data: {
          name: command.name,
          responsibleUserId: command.responsibleUserId,
          isTest: command.isTest,
        },
      });
      await tx.auditEvent.create({
        data: {
          organizationId: organization.id,
          relatedUserId: command.responsibleUserId,
          actorUserId: command.actorUserId,
          isTest: command.isTest,
          eventType: "organization_created",
        },
      });
      return { id: organization.id };
    });
  }
}

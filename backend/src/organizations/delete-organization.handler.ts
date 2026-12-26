import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInNewTransaction } from "../database/helpers";

@Injectable()
export class DeleteOrganizationHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(command: { id: string; isTest: boolean; actorUserId: string }) {
    return runInNewTransaction(this.prisma, async (tx) => {
      const result = await tx.organization.updateMany({
        where: { id: command.id, isTest: command.isTest, deletedAt: null },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (result.count !== 1)
        throw new NotFoundException("Organization not found");
      await tx.auditEvent.create({
        data: {
          organizationId: command.id,
          actorUserId: command.actorUserId,
          isTest: command.isTest,
          eventType: "organization_deleted",
        },
      });
    });
  }
}

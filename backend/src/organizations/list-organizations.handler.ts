import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class ListOrganizationsHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(query: { isTest: boolean; includeDeleted?: boolean }) {
    return this.prisma.organization.findMany({
      where: {
        isTest: query.isTest,
        deletedAt: query.includeDeleted ? undefined : null,
      },
      include: {
        responsibleUser: {
          select: {
            id: true,
            fullName: true,
            email: true,
            status: true,
            deletedAt: true,
          },
        },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }
}

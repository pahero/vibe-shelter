import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class GetOrganizationHandler {
  constructor(private readonly prisma: PrismaService) {}
  async handle(query: { id: string; isTest: boolean }) {
    const organization = await this.prisma.organization.findFirst({
      where: { id: query.id, isTest: query.isTest, deletedAt: null },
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
    });
    if (!organization) throw new NotFoundException("Organization not found");
    return organization;
  }
}

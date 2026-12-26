import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class ListVetClinicsHandler {
  constructor(private readonly prisma: PrismaService) {}
  handle(query: { isTest: boolean; includeDeleted?: boolean }) {
    return this.prisma.vetClinic.findMany({
      where: {
        isTest: query.isTest,
        deletedAt: query.includeDeleted ? undefined : null,
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }
}

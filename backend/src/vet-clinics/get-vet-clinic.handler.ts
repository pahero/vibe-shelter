import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class GetVetClinicHandler {
  constructor(private readonly prisma: PrismaService) {}
  async handle(query: { id: string; isTest: boolean }) {
    const clinic = await this.prisma.vetClinic.findFirst({
      where: { id: query.id, isTest: query.isTest, deletedAt: null },
    });
    if (!clinic) throw new NotFoundException("Vet clinic not found");
    return clinic;
  }
}

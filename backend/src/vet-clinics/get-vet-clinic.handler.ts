import {
  RealPrisma8Service,
  type Prisma8Service,
} from "@/database/prisma8.service";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";

@Injectable()
export class GetVetClinicHandler {
  constructor(
    @Inject(RealPrisma8Service)
    private readonly prisma: Prisma8Service,
  ) {}
  async handle(query: { id: string; isTest: boolean }) {
    const clinic = await this.prisma.db.orm.public.VetClinic.where({
      id: query.id,
      isTest: query.isTest,
      deletedAt: null,
    }).first();
    if (!clinic) throw new NotFoundException("Vet clinic not found");
    return clinic;
  }
}

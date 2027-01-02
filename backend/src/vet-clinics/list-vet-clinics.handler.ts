import { Inject, Injectable } from "@nestjs/common";
import {
  RealPrisma8Service,
  type Prisma8Service,
} from "../database/prisma8.service";

@Injectable()
export class ListVetClinicsHandler {
  constructor(
    @Inject(RealPrisma8Service)
    private readonly prisma: Prisma8Service,
  ) {}
  handle(query: { isTest: boolean; includeDeleted?: boolean }) {
    return this.prisma.db.orm.public.VetClinic.where({
      isTest: query.isTest,
    })
      .with((clinics) =>
        query.includeDeleted ? undefined : clinics.where({ deletedAt: null }),
      )
      .orderBy([(clinic) => clinic.name.asc(), (clinic) => clinic.id.asc()])
      .all();
  }
}

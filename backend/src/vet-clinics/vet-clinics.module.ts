import { Module } from "@nestjs/common";
import { AdminRoleGuard, JwtAuthGuard } from "../auth";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { VetClinicsController } from "./vet-clinics.controller";
import { CreateVetClinicHandler } from "./create-vet-clinic.handler";
import { UpdateVetClinicHandler } from "./update-vet-clinic.handler";
import { DeleteVetClinicHandler } from "./delete-vet-clinic.handler";
import { RestoreVetClinicHandler } from "./restore-vet-clinic.handler";
import { GetVetClinicHandler } from "./get-vet-clinic.handler";
import { ListVetClinicsHandler } from "./list-vet-clinics.handler";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [VetClinicsController],
  providers: [
    CreateVetClinicHandler,
    UpdateVetClinicHandler,
    DeleteVetClinicHandler,
    RestoreVetClinicHandler,
    GetVetClinicHandler,
    ListVetClinicsHandler,
    JwtAuthGuard,
    AdminRoleGuard,
  ],
})
export class VetClinicsModule {}

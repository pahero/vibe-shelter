import { Module } from "@nestjs/common";
import { AdminRoleGuard, JwtAuthGuard } from "../auth";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { OrganizationsController } from "./organizations.controller";
import { CreateOrganizationHandler } from "./create-organization.handler";
import { UpdateOrganizationHandler } from "./update-organization.handler";
import { DeleteOrganizationHandler } from "./delete-organization.handler";
import { RestoreOrganizationHandler } from "./restore-organization.handler";
import { GetOrganizationHandler } from "./get-organization.handler";
import { ListOrganizationsHandler } from "./list-organizations.handler";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [OrganizationsController],
  providers: [
    CreateOrganizationHandler,
    UpdateOrganizationHandler,
    DeleteOrganizationHandler,
    RestoreOrganizationHandler,
    GetOrganizationHandler,
    ListOrganizationsHandler,
    JwtAuthGuard,
    AdminRoleGuard,
  ],
})
export class OrganizationsModule {}

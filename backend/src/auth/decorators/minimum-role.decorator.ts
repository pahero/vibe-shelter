import { applyDecorators, UseGuards } from "@nestjs/common";
import { StaffRoleGuard } from "../staff-role.guard";
import { AdminRoleGuard } from "../admin-role.guard";
import { OwnerRoleGuard } from "../owner-role.guard";

export const Staff = () => applyDecorators(UseGuards(StaffRoleGuard));
export const Admin = () => applyDecorators(UseGuards(AdminRoleGuard));
export const Owner = () => applyDecorators(UseGuards(OwnerRoleGuard));

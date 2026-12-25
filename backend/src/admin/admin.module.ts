import { Module } from "@nestjs/common";
import { AdminUsersController } from "./admin.controller";
import { UsersModule } from "@/users/users.module";
import { AuthModule } from "@/auth/auth.module";
import { AdminRoleGuard, JwtAuthGuard } from "@/auth";
import { DatabaseModule } from "@/database/database.module";
import { InvoiceRecognitionController } from "./invoice-recognition.controller";
import { InvoiceRecognitionHandler } from "./invoice-recognition.handler";

@Module({
  imports: [UsersModule, AuthModule, DatabaseModule],
  controllers: [AdminUsersController, InvoiceRecognitionController],
  providers: [JwtAuthGuard, AdminRoleGuard, InvoiceRecognitionHandler],
})
export class AdminModule {}

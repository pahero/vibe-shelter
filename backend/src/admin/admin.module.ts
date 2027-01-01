import { Module } from "@nestjs/common";
import { AdminUsersController } from "./admin.controller";
import { UsersModule } from "@/users/users.module";
import { AuthModule } from "@/auth/auth.module";
import { AdminRoleGuard, JwtAuthGuard } from "@/auth";
import { DatabaseModule } from "@/database/database.module";
import { InvoiceRecognitionController } from "./invoice-recognition.controller";
import { InvoiceRecognitionHandler } from "./invoice-recognition.handler";
import { CatPhotoUrlService } from "../cats/cat-photo-url.service";
import { DownloadInvoiceHandler } from "./download-invoice.handler";
import { ImportInvoiceHandler } from "./import-invoice.handler";
import { InvoicesController } from "./invoices.controller";
import { ListInvoicesHandler } from "./list-invoices.handler";
import { DeleteInvoiceHandler } from "./delete-invoice.handler";
import { GetInvoiceHandler } from "./get-invoice.handler";
import { UpdateInvoiceHandler } from "./update-invoice.handler";
import { RestoreInvoiceHandler } from "./restore-invoice.handler";

@Module({
  imports: [UsersModule, AuthModule, DatabaseModule],
  controllers: [
    AdminUsersController,
    InvoiceRecognitionController,
    InvoicesController,
  ],
  providers: [
    JwtAuthGuard,
    AdminRoleGuard,
    InvoiceRecognitionHandler,
    CatPhotoUrlService,
    ImportInvoiceHandler,
    ListInvoicesHandler,
    DownloadInvoiceHandler,
    GetInvoiceHandler,
    UpdateInvoiceHandler,
    DeleteInvoiceHandler,
    RestoreInvoiceHandler,
  ],
})
export class AdminModule {}

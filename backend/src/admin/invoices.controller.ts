import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CurrentUser, JwtAuthGuard } from "../auth";
import { Admin } from "../auth/decorators/minimum-role.decorator";
import { DirectoryIdDto, DirectoryListDto } from "../directory-request.dto";
import { DownloadInvoiceHandler } from "./download-invoice.handler";
import { ImportInvoiceDto, InvoiceUpload } from "./import-invoice.dto";
import { ImportInvoiceHandler } from "./import-invoice.handler";
import { INVOICE_PDF_LIMIT } from "./invoice-pdf";
import { ListInvoicesHandler } from "./list-invoices.handler";
import { DeleteInvoiceHandler } from "./delete-invoice.handler";
import { GetInvoiceHandler } from "./get-invoice.handler";
import { UpdateInvoiceDto } from "./update-invoice.dto";
import { UpdateInvoiceHandler } from "./update-invoice.handler";
import { RestoreInvoiceHandler } from "./restore-invoice.handler";

type User = { id: string; isTest: boolean };

@Controller("api/invoices")
@Admin()
@UseGuards(JwtAuthGuard)
export class InvoicesController {
  constructor(
    private readonly importHandler: ImportInvoiceHandler,
    private readonly listHandler: ListInvoicesHandler,
    private readonly downloadHandler: DownloadInvoiceHandler,
    private readonly getHandler: GetInvoiceHandler,
    private readonly updateHandler: UpdateInvoiceHandler,
    private readonly deleteHandler: DeleteInvoiceHandler,
    private readonly restoreHandler: RestoreInvoiceHandler,
  ) {}

  @Get()
  list(@Query() dto: DirectoryListDto, @CurrentUser() user: User) {
    return this.listHandler.handle(dto.toQuery(user));
  }

  @Get(":id")
  get(@Param() params: DirectoryIdDto, @CurrentUser() user: User) {
    return this.getHandler.handle(params.toQuery(user));
  }

  @Patch(":id")
  update(
    @Param() params: DirectoryIdDto,
    @Body() dto: UpdateInvoiceDto,
    @CurrentUser() user: User,
  ) {
    return this.updateHandler.handle(dto.toCommand(params.id, user));
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param() params: DirectoryIdDto, @CurrentUser() user: User) {
    await this.deleteHandler.handle(params.toCommand(user));
  }

  @Post(":id/restore")
  @HttpCode(HttpStatus.OK)
  restore(@Param() params: DirectoryIdDto, @CurrentUser() user: User) {
    return this.restoreHandler.handle(params.toCommand(user));
  }

  @Post()
  @UseInterceptors(
    FileInterceptor("file", {
      limits: {
        fileSize: INVOICE_PDF_LIMIT,
        fieldSize: 2 * 1024 * 1024,
        fields: 3,
        files: 1,
      },
    }),
  )
  import(
    @Body() dto: ImportInvoiceDto,
    @UploadedFile() file: InvoiceUpload | undefined,
    @CurrentUser() user: User,
  ) {
    return this.importHandler.handle(dto.toCommand(file, user));
  }

  @Get(":id/pdf")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async download(@Param() params: DirectoryIdDto, @CurrentUser() user: User) {
    const { pdf, fileName } = await this.downloadHandler.handle(
      params.toQuery(user),
    );
    const encodedName = encodeURIComponent(fileName).replace(
      /['()*]/g,
      (character) => `%${character.charCodeAt(0).toString(16)}`,
    );
    return new StreamableFile(pdf, {
      type: "application/pdf",
      disposition: `attachment; filename="invoice.pdf"; filename*=UTF-8''${encodedName}`,
    });
  }
}

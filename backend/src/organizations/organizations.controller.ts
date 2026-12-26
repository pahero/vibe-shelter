import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser, JwtAuthGuard } from "../auth";
import { Admin } from "../auth/decorators/minimum-role.decorator";
import { DirectoryIdDto, DirectoryListDto } from "../directory-request.dto";
import {
  CreateOrganizationDto,
  RestoreOrganizationDto,
  UpdateOrganizationDto,
} from "./organization.dto";
import { CreateOrganizationHandler } from "./create-organization.handler";
import { UpdateOrganizationHandler } from "./update-organization.handler";
import { DeleteOrganizationHandler } from "./delete-organization.handler";
import { RestoreOrganizationHandler } from "./restore-organization.handler";
import { GetOrganizationHandler } from "./get-organization.handler";
import { ListOrganizationsHandler } from "./list-organizations.handler";

type User = { id: string; isTest: boolean };

@Controller("api/organizations")
@UseGuards(JwtAuthGuard)
export class OrganizationsController {
  constructor(
    private readonly createHandler: CreateOrganizationHandler,
    private readonly updateHandler: UpdateOrganizationHandler,
    private readonly deleteHandler: DeleteOrganizationHandler,
    private readonly restoreHandler: RestoreOrganizationHandler,
    private readonly getHandler: GetOrganizationHandler,
    private readonly listHandler: ListOrganizationsHandler,
  ) {}

  @Post()
  @Admin()
  create(@Body() dto: CreateOrganizationDto, @CurrentUser() user: User) {
    return this.createHandler.handle(dto.toCommand(user.isTest, user.id));
  }

  @Get()
  list(@Query() dto: DirectoryListDto, @CurrentUser() user: User) {
    return this.listHandler.handle(dto.toQuery(user));
  }

  @Get(":id")
  get(@Param() dto: DirectoryIdDto, @CurrentUser() user: User) {
    return this.getHandler.handle(dto.toQuery(user));
  }

  @Patch(":id")
  @Admin()
  update(
    @Param() params: DirectoryIdDto,
    @Body() dto: UpdateOrganizationDto,
    @CurrentUser() user: User,
  ) {
    return this.updateHandler.handle(
      dto.toCommand(params.id, user.isTest, user.id),
    );
  }

  @Delete(":id")
  @Admin()
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param() dto: DirectoryIdDto, @CurrentUser() user: User) {
    await this.deleteHandler.handle(dto.toCommand(user));
  }

  @Post(":id/restore")
  @Admin()
  @HttpCode(HttpStatus.OK)
  restore(
    @Param() params: DirectoryIdDto,
    @Body() dto: RestoreOrganizationDto,
    @CurrentUser() user: User,
  ) {
    return this.restoreHandler.handle(
      dto.toCommand(params.id, user.isTest, user.id),
    );
  }
}

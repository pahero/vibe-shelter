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
import { CreateVetClinicDto, UpdateVetClinicDto } from "./vet-clinic.dto";
import { CreateVetClinicHandler } from "./create-vet-clinic.handler";
import { UpdateVetClinicHandler } from "./update-vet-clinic.handler";
import { DeleteVetClinicHandler } from "./delete-vet-clinic.handler";
import { RestoreVetClinicHandler } from "./restore-vet-clinic.handler";
import { GetVetClinicHandler } from "./get-vet-clinic.handler";
import { ListVetClinicsHandler } from "./list-vet-clinics.handler";

type User = { id: string; isTest: boolean };

@Controller("api/vet-clinics")
@UseGuards(JwtAuthGuard)
export class VetClinicsController {
  constructor(
    private readonly createHandler: CreateVetClinicHandler,
    private readonly updateHandler: UpdateVetClinicHandler,
    private readonly deleteHandler: DeleteVetClinicHandler,
    private readonly restoreHandler: RestoreVetClinicHandler,
    private readonly getHandler: GetVetClinicHandler,
    private readonly listHandler: ListVetClinicsHandler,
  ) {}

  @Post()
  @Admin()
  create(@Body() dto: CreateVetClinicDto, @CurrentUser() user: User) {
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
    @Body() dto: UpdateVetClinicDto,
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
  restore(@Param() dto: DirectoryIdDto, @CurrentUser() user: User) {
    return this.restoreHandler.handle(dto.toCommand(user));
  }
}

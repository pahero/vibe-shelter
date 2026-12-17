import { Staff } from "@/auth/decorators/minimum-role.decorator";
import {
  Body,
  Controller,
  Delete,
  UploadedFile,
  UseInterceptors,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { CurrentUser, JwtAuthGuard } from "../auth";
import { ListAllCatHistoryQuery } from "../cats/queries/list-all-cat-history.query";
import { AssignCatToFlightHandler } from "./commands/assign-cat-to-flight.handler";
import { ArchiveFlightHandler } from "./commands/archive-flight.handler";
import { CreateFlightHandler } from "./commands/create-flight.handler";
import { DeleteFlightCatAssignmentHandler } from "./commands/delete-flight-cat-assignment.handler";
import { DeleteFlightHandler } from "./commands/delete-flight.handler";
import { AddFlightPhotoHandler } from "./commands/add-flight-photo.handler";
import { DeleteFlightPhotoHandler } from "./commands/delete-flight-photo.handler";
import { PrimaryPhotoUpload } from "../cats/cats.types";
import { RestoreFlightCatAssignmentHandler } from "./commands/restore-flight-cat-assignment.handler";
import { RestoreFlightHandler } from "./commands/restore-flight.handler";
import { UpdateFlightCatAssignmentHandler } from "./commands/update-flight-cat-assignment.handler";
import { UpdateFlightHandler } from "./commands/update-flight.handler";
import {
  AssignCatToFlightDto,
  UpdateFlightCatAssignmentDto,
} from "./dto/flight-assignment.dto";
import { CreateFlightDto, UpdateFlightDto } from "./dto/flight.dto";
import { GetFlightHandler } from "./queries/get-flight.handler";
import { ListFlightsHandler } from "./queries/list-flights.handler";
import { ListFlightPhotosHandler } from "./queries/list-flight-photos.handler";

type AuthenticatedUser = { id: string; isTest: boolean };

@Controller("api/flights")
@UseGuards(JwtAuthGuard)
export class FlightsController {
  constructor(
    private readonly createFlight: CreateFlightHandler,
    private readonly addFlightPhoto: AddFlightPhotoHandler,
    private readonly deleteFlightPhoto: DeleteFlightPhotoHandler,
    private readonly updateFlight: UpdateFlightHandler,
    private readonly deleteFlight: DeleteFlightHandler,
    private readonly restoreFlight: RestoreFlightHandler,
    private readonly assignCat: AssignCatToFlightHandler,
    private readonly updateAssignment: UpdateFlightCatAssignmentHandler,
    private readonly deleteAssignment: DeleteFlightCatAssignmentHandler,
    private readonly restoreAssignment: RestoreFlightCatAssignmentHandler,
    private readonly listFlights: ListFlightsHandler,
    private readonly listFlightPhotos: ListFlightPhotosHandler,
    private readonly getFlight: GetFlightHandler,
    private readonly listAllCatHistoryQuery: ListAllCatHistoryQuery,
    private readonly archiveFlight: ArchiveFlightHandler,
  ) {}

  @Get("deleted")
  listDeleted(@CurrentUser() user: AuthenticatedUser) {
    return this.listFlights.handle(user.isTest, true);
  }

  @Get(":id/history")
  listFlightHistory(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.listAllCatHistoryQuery.execute({
      flightId,
      currentUserIsTest: user.isTest,
    });
  }

  @Get(":id/photos")
  listPhotos(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.listFlightPhotos.handle(flightId, user.isTest);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.listFlights.handle(user.isTest, false);
  }

  @Staff()

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateFlightDto, @CurrentUser() user: AuthenticatedUser) {
    return this.createFlight.handle(dto.toCommand(user.id, user.isTest));
  }

  @Staff()

  @Post(":id/photos")
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor("photo", { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  addPhoto(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() photo?: PrimaryPhotoUpload,
  ) {
    return this.addFlightPhoto.handle(flightId, photo, user.id, user.isTest);
  }

  @Get(":id")
  get(@Param("id") flightId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.getFlight.handle(flightId, user.isTest);
  }

  @Staff()

  @Patch(":id")
  update(
    @Param("id") flightId: string,
    @Body() dto: UpdateFlightDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.updateFlight.handle(
      dto.toCommand(flightId, user.id, user.isTest),
    );
  }

  @Staff()

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.deleteFlight.handle(flightId, user.id, user.isTest);
  }

  @Staff()

  @Delete(":id/photos/:photoId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removePhoto(
    @Param("id") flightId: string,
    @Param("photoId") photoId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.deleteFlightPhoto.handle(
      flightId,
      photoId,
      user.id,
      user.isTest,
    );
  }

  @Staff()

  @Post(":id/restore")
  restore(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.restoreFlight.handle(flightId, user.id, user.isTest);
  }

  @Staff()

  @Post(":id/archive")
  archive(
    @Param("id") flightId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.archiveFlight.handle(flightId, user.id, user.isTest);
  }

  @Staff()

  @Post(":id/cats")
  @HttpCode(HttpStatus.CREATED)
  assign(
    @Param("id") flightId: string,
    @Body() dto: AssignCatToFlightDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assignCat.handle(dto.toCommand(flightId, user.id, user.isTest));
  }

  @Staff()

  @Patch("assignments/:assignmentId")
  updateCatAssignment(
    @Param("assignmentId") assignmentId: string,
    @Body() dto: UpdateFlightCatAssignmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.updateAssignment.handle(
      dto.toCommand(assignmentId, user.id, user.isTest),
    );
  }

  @Staff()

  @Delete("assignments/:assignmentId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeCatAssignment(
    @Param("assignmentId") assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.deleteAssignment.handle(assignmentId, user.id, user.isTest);
  }

  @Staff()

  @Post("assignments/:assignmentId/restore")
  restoreCatAssignment(
    @Param("assignmentId") assignmentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.restoreAssignment.handle(assignmentId, user.id, user.isTest);
  }
}

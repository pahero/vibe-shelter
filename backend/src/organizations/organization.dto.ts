import { IsString, Matches, ValidateIf } from "class-validator";

export class CreateOrganizationDto {
  @IsString()
  @Matches(/\S/)
  name!: string;

  @IsString()
  @Matches(/\S/)
  responsibleUserId!: string;

  toCommand(isTest: boolean, actorUserId: string) {
    return {
      name: this.name.trim(),
      responsibleUserId: this.responsibleUserId.trim(),
      isTest,
      actorUserId,
    };
  }
}

export class UpdateOrganizationDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  name?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  responsibleUserId?: string;

  toCommand(id: string, isTest: boolean, actorUserId: string) {
    return {
      id,
      isTest,
      actorUserId,
      name: this.name?.trim(),
      responsibleUserId: this.responsibleUserId?.trim(),
    };
  }
}

export class RestoreOrganizationDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  responsibleUserId?: string;

  toCommand(id: string, isTest: boolean, actorUserId: string) {
    return {
      id,
      isTest,
      actorUserId,
      responsibleUserId: this.responsibleUserId?.trim(),
    };
  }
}

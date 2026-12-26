import { IsEmail, IsString, Matches, ValidateIf } from "class-validator";

export class CreateVetClinicDto {
  @IsString()
  @Matches(/\S/)
  name!: string;

  @ValidateIf((_object, value: unknown) => value != null && value !== "")
  @IsEmail()
  email?: string | null;

  @ValidateIf((_object, value: unknown) => value != null)
  @IsString()
  phone?: string | null;

  @ValidateIf((_object, value: unknown) => value != null)
  @IsString()
  address?: string | null;

  toCommand(isTest: boolean, actorUserId: string) {
    return {
      name: this.name.trim(),
      email: this.email?.trim() || null,
      phone: this.phone?.trim() || null,
      address: this.address?.trim() || null,
      isTest,
      actorUserId,
    };
  }
}

export class UpdateVetClinicDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  name?: string;

  @ValidateIf((_object, value: unknown) => value != null && value !== "")
  @IsEmail()
  email?: string | null;

  @ValidateIf((_object, value: unknown) => value != null)
  @IsString()
  phone?: string | null;

  @ValidateIf((_object, value: unknown) => value != null)
  @IsString()
  address?: string | null;

  toCommand(id: string, isTest: boolean, actorUserId: string) {
    return {
      id,
      isTest,
      actorUserId,
      name: this.name?.trim(),
      email: this.email === undefined ? undefined : this.email?.trim() || null,
      phone: this.phone === undefined ? undefined : this.phone?.trim() || null,
      address:
        this.address === undefined ? undefined : this.address?.trim() || null,
    };
  }
}

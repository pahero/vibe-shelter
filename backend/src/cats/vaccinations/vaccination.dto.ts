import { BadRequestException } from "@nestjs/common";
import { VaccinationType } from "@prisma/client";
import { IsDateString, IsIn, IsOptional, IsString } from "class-validator";

export type VaccinationPayload = {
  type: VaccinationType;
  date: Date;
  validFrom?: Date | null;
  nextDueDate?: Date | null;
  vaccineName: string;
  reminderDueAt?: Date;
};

const TYPES = Object.values(VaccinationType);
const TYPE_LABELS: Record<VaccinationType, string> = {
  CORE: "Core",
  RABIES: "Rabies",
  OTHER: "Other",
};

function parseDate(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException("Date must be a valid ISO date");
  }
  return date;
}

function parseOptionalDate(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return parseDate(value);
}

function parseReminderDueAt(
  nextDueDate: Date | null | undefined,
  value: string | undefined,
): Date | undefined {
  if (!nextDueDate) {
    if (value)
      throw new BadRequestException("reminderDueAt requires nextDueDate");
    return undefined;
  }
  if (!value || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))
    throw new BadRequestException(
      "reminderDueAt with a timezone offset is required",
    );
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()) || result >= nextDueDate)
    throw new BadRequestException(
      "reminderDueAt must be a valid time before nextDueDate",
    );
  return result;
}

function optionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return value;
  return value.trim() || null;
}

function requiredText(value: string): string {
  const text = value.trim();
  if (!text) throw new BadRequestException("vaccineName is required");
  return text;
}

function parseType(value: string): VaccinationType {
  if (TYPES.includes(value as VaccinationType)) return value as VaccinationType;
  throw new BadRequestException(`type must be one of: ${TYPES.join(", ")}`);
}

export class CreateVaccinationDto {
  @IsIn(TYPES)
  type!: string;

  @IsDateString()
  date!: string;

  @IsDateString()
  @IsOptional()
  validFrom?: string | null;

  @IsDateString()
  @IsOptional()
  nextDueDate?: string | null;

  @IsDateString()
  @IsOptional()
  reminderDueAt?: string;

  @IsString()
  @IsOptional()
  vaccineName?: string | null;

  toCommand(): VaccinationPayload {
    const type = parseType(this.type);
    const validFrom = parseOptionalDate(this.validFrom);
    const nextDueDate = parseOptionalDate(this.nextDueDate);
    const reminderDueAt = parseReminderDueAt(nextDueDate, this.reminderDueAt);
    if (type === VaccinationType.RABIES && !validFrom) {
      throw new BadRequestException(
        "validFrom is required for rabies vaccinations",
      );
    }
    return {
      type,
      date: parseDate(this.date),
      validFrom,
      nextDueDate,
      ...(reminderDueAt ? { reminderDueAt } : {}),
      vaccineName: this.vaccineName?.trim() || TYPE_LABELS[type],
    };
  }
}

export class UpdateVaccinationDto {
  @IsIn(TYPES)
  @IsOptional()
  type?: string;

  @IsDateString()
  @IsOptional()
  date?: string;

  @IsDateString()
  @IsOptional()
  validFrom?: string | null;

  @IsDateString()
  @IsOptional()
  nextDueDate?: string | null;

  @IsDateString()
  @IsOptional()
  reminderDueAt?: string;

  @IsString()
  @IsOptional()
  vaccineName?: string;

  toCommand(): Partial<VaccinationPayload> {
    const type = this.type === undefined ? undefined : parseType(this.type);
    const validFrom = parseOptionalDate(this.validFrom);
    const nextDueDate = parseOptionalDate(this.nextDueDate);
    const reminderDueAt = parseReminderDueAt(nextDueDate, this.reminderDueAt);
    if (type === VaccinationType.RABIES && !validFrom) {
      throw new BadRequestException(
        "validFrom is required for rabies vaccinations",
      );
    }
    return {
      ...(type !== undefined ? { type } : {}),
      ...(this.date !== undefined ? { date: parseDate(this.date) } : {}),
      ...(this.validFrom !== undefined ? { validFrom } : {}),
      ...(this.nextDueDate !== undefined ? { nextDueDate } : {}),
      ...(reminderDueAt ? { reminderDueAt } : {}),
      ...(this.vaccineName !== undefined
        ? { vaccineName: requiredText(this.vaccineName) }
        : {}),
    };
  }
}

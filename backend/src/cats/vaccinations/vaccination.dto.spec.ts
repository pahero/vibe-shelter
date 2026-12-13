import { BadRequestException } from "@nestjs/common";
import { CreateVaccinationDto, UpdateVaccinationDto } from "./vaccination.dto";

describe("Vaccination DTOs", () => {
  it("parses required and optional vaccination fields", () => {
    const dto = Object.assign(new CreateVaccinationDto(), {
      type: "CORE",
      date: "2026-01-02",
      nextDueDate: "2027-01-02",
      reminderDueAt: "2026-12-31T09:00:00.000Z",
      vaccineName: "  Core vaccine  ",
    });
    expect(dto.toCommand()).toEqual({
      type: "CORE",
      date: new Date("2026-01-02"),
      nextDueDate: new Date("2027-01-02"),
      reminderDueAt: new Date("2026-12-31T09:00:00.000Z"),
      vaccineName: "Core vaccine",
    });
  });

  it("defaults an omitted vaccine name to the type and requires rabies valid-from while allowing due date to be omitted or cleared", () => {
    expect(
      Object.assign(new CreateVaccinationDto(), {
        type: "RABIES",
        date: "2026-01-02",
        validFrom: "2026-01-23",
        vaccineName: "Rabies vaccine",
      }).toCommand(),
    ).toEqual({
      type: "RABIES",
      date: new Date("2026-01-02"),
      validFrom: new Date("2026-01-23"),
      nextDueDate: undefined,
      vaccineName: "Rabies vaccine",
    });
    expect(
      Object.assign(new UpdateVaccinationDto(), {
        nextDueDate: "",
        vaccineName: "Updated name",
      }).toCommand(),
    ).toEqual({ nextDueDate: null, vaccineName: "Updated name" });
    expect(() =>
      Object.assign(new CreateVaccinationDto(), {
        type: "RABIES",
        date: "2026-01-02",
      }).toCommand(),
    ).toThrow(BadRequestException);
    for (const [type, expectedName] of [
      ["CORE", "Core"],
      ["RABIES", "Rabies"],
      ["OTHER", "Other"],
    ]) {
      expect(
        Object.assign(new CreateVaccinationDto(), {
          type,
          date: "2026-01-02",
          ...(type === "RABIES" ? { validFrom: "2026-01-23" } : {}),
          vaccineName: " ",
        }).toCommand().vaccineName,
      ).toBe(expectedName);
    }
  });

  it("rejects invalid required or optional dates and types", () => {
    expect(() =>
      Object.assign(new CreateVaccinationDto(), {
        type: "BAD",
        date: "2026-01-01",
      }).toCommand(),
    ).toThrow(BadRequestException);
    expect(() =>
      Object.assign(new CreateVaccinationDto(), {
        type: "CORE",
        date: "not-date",
      }).toCommand(),
    ).toThrow(BadRequestException);
    expect(() =>
      Object.assign(new UpdateVaccinationDto(), {
        nextDueDate: "not-date",
      }).toCommand(),
    ).toThrow(BadRequestException);
    expect(() =>
      Object.assign(new UpdateVaccinationDto(), { type: "BAD" }).toCommand(),
    ).toThrow(BadRequestException);
  });

  it("requires a valid offset-aware reminder timestamp before the due date", () => {
    for (const reminderDueAt of [
      undefined,
      "invalid",
      "2026-12-31T09:00:00",
      "invalidZ",
      "2027-01-02T00:00:00Z",
      "2027-01-03T00:00:00Z",
    ]) {
      expect(() =>
        Object.assign(new UpdateVaccinationDto(), {
          nextDueDate: "2027-01-02",
          reminderDueAt,
        }).toCommand(),
      ).toThrow(BadRequestException);
    }
    expect(() =>
      Object.assign(new UpdateVaccinationDto(), {
        nextDueDate: null,
        reminderDueAt: "2026-12-31T09:00:00Z",
      }).toCommand(),
    ).toThrow(BadRequestException);
    expect(
      Object.assign(new UpdateVaccinationDto(), {
        nextDueDate: "2027-01-02",
        reminderDueAt: "2026-12-31T07:00:00Z",
      }).toCommand(),
    ).toEqual({
      nextDueDate: new Date("2027-01-02"),
      reminderDueAt: new Date("2026-12-31T07:00:00Z"),
    });
    expect(
      Object.assign(new UpdateVaccinationDto(), {
        nextDueDate: "2027-01-02",
        reminderDueAt: "2026-12-28T09:30:12.123Z",
      }).toCommand(),
    ).toEqual({
      nextDueDate: new Date("2027-01-02"),
      reminderDueAt: new Date("2026-12-28T09:30:12.123Z"),
    });
  });
});

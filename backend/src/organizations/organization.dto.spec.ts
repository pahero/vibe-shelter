import {
  CreateOrganizationDto,
  RestoreOrganizationDto,
  UpdateOrganizationDto,
} from "./organization.dto";
import { DirectoryIdDto, DirectoryListDto } from "../directory-request.dto";

describe("organization request conversion", () => {
  it("normalizes creation fields", () => {
    const dto = Object.assign(new CreateOrganizationDto(), {
      name: " Name ",
      responsibleUserId: " user ",
    });
    expect(dto.toCommand(true, "actor")).toEqual({
      name: "Name",
      responsibleUserId: "user",
      isTest: true,
      actorUserId: "actor",
    });
  });
  it("normalizes update fields and preserves missing values", () => {
    const dto = Object.assign(new UpdateOrganizationDto(), {
      name: " Name ",
      responsibleUserId: " user ",
    });
    expect(dto.toCommand("id", false, "actor")).toEqual({
      id: "id",
      isTest: false,
      actorUserId: "actor",
      name: "Name",
      responsibleUserId: "user",
    });
    expect(new UpdateOrganizationDto().toCommand("id", false, "actor")).toEqual(
      {
        id: "id",
        isTest: false,
        actorUserId: "actor",
        name: undefined,
        responsibleUserId: undefined,
      },
    );
  });
  it("normalizes optional replacement on restore", () => {
    expect(
      Object.assign(new RestoreOrganizationDto(), {
        responsibleUserId: " user ",
      }).toCommand("id", true, "actor").responsibleUserId,
    ).toBe("user");
    expect(
      new RestoreOrganizationDto().toCommand("id", true, "actor")
        .responsibleUserId,
    ).toBeUndefined();
  });
  it("projects route parameters and user context", () => {
    const dto = Object.assign(new DirectoryIdDto(), { id: "id" });
    expect(dto.toQuery({ id: "actor", isTest: true })).toEqual({
      id: "id",
      isTest: true,
    });
    expect(dto.toCommand({ id: "actor", isTest: true })).toEqual({
      id: "id",
      isTest: true,
      actorUserId: "actor",
    });
    expect(
      new DirectoryListDto().toQuery({ id: "actor", isTest: false }),
    ).toEqual({ isTest: false, includeDeleted: false });
    expect(
      Object.assign(new DirectoryListDto(), { includeDeleted: "true" }).toQuery(
        {
          id: "actor",
          isTest: true,
        },
      ),
    ).toEqual({ isTest: true, includeDeleted: true });
    expect(
      Object.assign(new DirectoryListDto(), {
        includeDeleted: "false",
      }).toQuery({
        id: "actor",
        isTest: false,
      }),
    ).toEqual({ isTest: false, includeDeleted: false });
  });
});

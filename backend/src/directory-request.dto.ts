import { IsIn, IsOptional, IsString } from "class-validator";

type DirectoryUser = { id: string; isTest: boolean };

export class DirectoryIdDto {
  @IsString()
  id!: string;

  toQuery(user: DirectoryUser) {
    return { id: this.id, isTest: user.isTest };
  }

  toCommand(user: DirectoryUser) {
    return { id: this.id, isTest: user.isTest, actorUserId: user.id };
  }
}

export class DirectoryListDto {
  @IsOptional()
  @IsIn(["true", "false"])
  includeDeleted?: string;

  toQuery(user: DirectoryUser) {
    return {
      isTest: user.isTest,
      includeDeleted: this.includeDeleted === "true",
    };
  }
}

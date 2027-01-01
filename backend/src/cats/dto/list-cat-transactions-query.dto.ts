import { Transform } from "class-transformer";
import { IsInt, Max, Min } from "class-validator";

export class ListCatTransactionsQueryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" && value.trim() !== "" ? Number(value) : value,
  )
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  skip = 0;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" && value.trim() !== "" ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  toQuery(catId: string, user: { isTest: boolean }) {
    return { catId, isTest: user.isTest, skip: this.skip, limit: this.limit };
  }
}

import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { ListCatTransactionsQueryDto } from "./list-cat-transactions-query.dto";

describe("ListCatTransactionsQueryDto", () => {
  it("provides defaults and the caller's partition", () => {
    const dto = plainToInstance(ListCatTransactionsQueryDto, {});
    expect(validateSync(dto)).toEqual([]);
    expect(dto.toQuery("cat", { isTest: true })).toEqual({
      catId: "cat",
      isTest: true,
      skip: 0,
      limit: 20,
    });
  });

  it("converts valid pagination values", () => {
    const dto = plainToInstance(ListCatTransactionsQueryDto, {
      skip: "20",
      limit: "100",
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.toQuery("cat", { isTest: false })).toEqual({
      catId: "cat",
      isTest: false,
      skip: 20,
      limit: 100,
    });
  });

  it.each([
    { skip: "-1" },
    { skip: "1.5" },
    { skip: "9007199254740992" },
    { limit: "0" },
    { limit: "101" },
    { limit: "bad" },
  ])("rejects invalid pagination (%#)", (input) => {
    expect(
      validateSync(plainToInstance(ListCatTransactionsQueryDto, input)).length,
    ).toBeGreaterThan(0);
  });
});

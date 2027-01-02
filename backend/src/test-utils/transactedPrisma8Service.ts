import { Prisma8Service } from "@/database/prisma8.service";
import { NoCollectionClasses } from "@prisma/orm-family-sql/orm-client";
import { Contract } from "../prisma/contract";
import { PostgresClient, PostgresTransactionContext } from "@prisma/orm-postgres/runtime";

export class TransactedPrisma8Service implements Prisma8Service {
  readonly db: PostgresClient<Contract, NoCollectionClasses>;
  constructor(
    tx: PostgresTransactionContext<
      Contract, import("@prisma/orm-family-sql/orm-client").NoCollectionClasses
    >
  ) {
    this.db = tx as unknown as PostgresClient<Contract, NoCollectionClasses>;
  }
}

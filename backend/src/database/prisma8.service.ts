import { createClient } from "@/prisma/db";
import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PostgresClient } from "@prisma/orm-postgres/runtime";

export interface Prisma8Service {
  readonly db: PostgresClient<
    import("../prisma/contract").Contract,
    import("@prisma/orm-family-sql/orm-client").NoCollectionClasses
  >;
}

@Injectable()
export class RealPrisma8Service implements Prisma8Service, OnModuleDestroy {
  readonly db: PostgresClient<
    import("../prisma/contract").Contract,
    import("@prisma/orm-family-sql/orm-client").NoCollectionClasses
  >;
  constructor(url: string) {
    this.db = createClient(url);
  }
  async onModuleDestroy() {
    await this.db.close();
  }
}

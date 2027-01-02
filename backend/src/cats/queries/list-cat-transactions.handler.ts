import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";

type CatTransactionsPage = {
  data: {
    id: string;
    description: string;
    organizationName: string;
    vetClinicName: string;
    quantity: string;
    unitPrice: string;
    total: string;
    createdAt: string;
  }[];
  total: number;
  balance: string;
  organizationBalances: {
    organizationId: string;
    organizationName: string;
    balance: string;
  }[];
};

@Injectable()
export class ListCatTransactionsHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle({
    catId,
    isTest,
    skip,
    limit,
  }: {
    catId: string;
    isTest: boolean;
    skip: number;
    limit: number;
  }) {
    // Keep the page, count, and balances on the same PostgreSQL snapshot.
    const [page] = await this.prisma.$queryRaw<CatTransactionsPage[]>`
      WITH active_cat AS (
        SELECT "id" FROM "Cat"
        WHERE "id" = ${catId} AND "isTest" = ${isTest} AND "deletedAt" IS NULL
      ),
      active_transactions AS (
        SELECT tx."id", tx."organizationId", tx."vetClinicId", tx."description",
               tx."quantity", tx."unitPrice", tx."total", tx."createdAt"
        FROM "cat_transactions" tx
        JOIN active_cat cat ON cat."id" = tx."catId"
        WHERE tx."deletedAt" IS NULL
      ),
      organization_totals AS (
        SELECT "organizationId", SUM("total") AS balance, COUNT(*) AS count
        FROM active_transactions
        GROUP BY "organizationId"
      ),
      transaction_page AS (
        SELECT * FROM active_transactions
        ORDER BY "createdAt" DESC, "id" DESC
        LIMIT ${limit} OFFSET ${skip}
      )
      SELECT
        (SELECT COALESCE(SUM(count), 0)::integer FROM organization_totals) AS total,
        (SELECT COALESCE(SUM(balance), 0)::text FROM organization_totals) AS balance,
        COALESCE((
          SELECT json_agg(json_build_object(
            'organizationId', org."id",
            'organizationName', org."name",
            'balance', totals.balance::text
          ) ORDER BY org."name", org."id")
          FROM organization_totals totals
          JOIN "Organization" org ON org."id" = totals."organizationId"
        ), '[]'::json) AS "organizationBalances",
        COALESCE((
          SELECT json_agg(json_build_object(
            'id', tx."id",
            'description', tx."description",
            'organizationName', org."name",
            'vetClinicName', clinic."name",
            'quantity', tx."quantity"::text,
            'unitPrice', tx."unitPrice"::text,
            'total', tx."total"::text,
            'createdAt', tx."createdAt" AT TIME ZONE 'UTC'
          ) ORDER BY tx."createdAt" DESC, tx."id" DESC)
          FROM transaction_page tx
          JOIN "Organization" org ON org."id" = tx."organizationId"
          JOIN "VetClinic" clinic ON clinic."id" = tx."vetClinicId"
        ), '[]'::json) AS data
      FROM active_cat
    `;
    if (!page) throw new NotFoundException("Cat not found");
    return { ...page, skip, limit };
  }
}

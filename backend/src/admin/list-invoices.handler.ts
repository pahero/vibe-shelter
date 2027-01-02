import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class ListInvoicesHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle({
    isTest,
    includeDeleted,
  }: {
    isTest: boolean;
    includeDeleted: boolean;
  }) {
    const active = { isTest, deletedAt: null };
    const [clinics, organizations, cats, invoices] = await Promise.all([
      this.prisma.vetClinic.findMany({
        where: active,
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      this.prisma.organization.findMany({
        where: active,
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      this.prisma.cat.findMany({
        where: active,
        orderBy: [{ name: "asc" }, { nameNumber: "asc" }],
        select: { id: true, name: true, nameNumber: true },
      }),
      this.prisma.invoice.findMany({
        where: includeDeleted ? { isTest } : active,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          fileName: true,
          createdAt: true,
          deletedAt: true,
          vetClinic: { select: { name: true } },
          organization: { select: { name: true } },
        },
      }),
    ]);
    return {
      clinics,
      organizations,
      cats,
      invoices: invoices.map(({ deletedAt, ...invoice }) => ({
        ...invoice,
        deleted: deletedAt !== null,
      })),
    };
  }
}

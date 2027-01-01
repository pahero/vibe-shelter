import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class GetInvoiceHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle(query: { id: string; isTest: boolean }) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { ...query, deletedAt: null },
      select: {
        id: true,
        fileName: true,
        version: true,
        vetClinic: { select: { id: true, name: true } },
        organization: { select: { id: true, name: true } },
        catTransactions: {
          where: { deletedAt: null },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            catId: true,
            cat: { select: { id: true, name: true, nameNumber: true } },
            description: true,
            quantity: true,
            unitPrice: true,
            total: true,
          },
        },
      },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    const { catTransactions, ...details } = invoice;
    return {
      ...details,
      positions: catTransactions.map((position) => ({
        ...position,
        quantity: position.quantity.toString(),
        unitPrice: position.unitPrice.toString(),
        total: position.total.toString(),
      })),
    };
  }
}

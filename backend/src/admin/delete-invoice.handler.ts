import { Injectable, NotFoundException } from "@nestjs/common";
import { runInNewTransaction } from "../database/helpers";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class DeleteInvoiceHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle({
    id,
    isTest,
    actorUserId,
  }: {
    id: string;
    isTest: boolean;
    actorUserId: string;
  }) {
    await runInNewTransaction(this.prisma, async (tx) => {
      const deletedAt = new Date();
      const invoice = await tx.invoice.updateManyAndReturn({
        where: { id, isTest, deletedAt: null },
        data: { deletedAt, version: { increment: 1 } },
        select: { vetClinicId: true, organizationId: true },
      });
      if (!invoice.length) throw new NotFoundException("Invoice not found");

      const positions = await tx.catTransaction.updateManyAndReturn({
        where: { invoiceId: id, deletedAt: null },
        data: { deletedAt, version: { increment: 1 } },
        select: { id: true, catId: true },
      });
      const event = { actorUserId, isTest, invoiceId: id };
      await tx.auditEvent.createMany({
        data: [
          { ...event, ...invoice[0], eventType: "invoice_deleted" },
          ...positions.map((position) => ({
            ...event,
            catId: position.catId,
            catTransactionId: position.id,
            eventType: "cat_transaction_deleted",
          })),
        ],
      });
    });
  }
}

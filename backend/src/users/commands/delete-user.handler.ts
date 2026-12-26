import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInNewTransaction } from "../../database/helpers";

@Injectable()
export class DeleteUserHandler {
  constructor(private readonly prisma: PrismaService) {}

  async handle(id: string): Promise<void> {
    await runInNewTransaction(this.prisma, async (tx) => {
      const user = await tx.user.findFirst({
        where: { id, deletedAt: null },
        select: { id: true },
      });
      if (!user) throw new NotFoundException("User not found");
      const updated = await tx.user.updateMany({
        where: { id, deletedAt: null },
        data: {
          deletedAt: new Date(),
          status: "INACTIVE",
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new NotFoundException("User not found");
      const organization = await tx.organization.findFirst({
        where: { responsibleUserId: id, deletedAt: null },
        select: { id: true },
      });
      if (organization)
        throw new ConflictException(
          "Reassign the user's organizations before deleting the user",
        );
    });
  }
}

import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { UpdateCurrentUserNameHandler } from "./update-current-user-name.handler";

describe("UpdateCurrentUserNameHandler", () => {
  it("updates the active user's name and increments their version", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.test`,
          fullName: "Original",
        },
      });
      await expect(
        new UpdateCurrentUserNameHandler(tx as PrismaService).handle(
          user.id,
          "Changed",
        ),
      ).resolves.toEqual({ id: user.id });
      await expect(
        tx.user.findUniqueOrThrow({ where: { id: user.id } }),
      ).resolves.toMatchObject({
        fullName: "Changed",
        version: user.version + 1,
      });
    });
  });

  it.each([{ status: "INACTIVE" as const }, { deletedAt: new Date() }])(
    "rejects an unavailable user (%#)",
    async (overrides) => {
      await runInTestTransaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: `${crypto.randomUUID()}@example.test`,
            fullName: "Original",
            ...overrides,
          },
        });
        await expect(
          new UpdateCurrentUserNameHandler(tx as PrismaService).handle(
            user.id,
            "Changed",
          ),
        ).rejects.toThrow(NotFoundException);
      });
    },
  );
});

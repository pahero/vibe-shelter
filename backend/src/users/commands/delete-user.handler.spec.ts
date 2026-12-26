import { ConflictException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { DeleteUserHandler } from "./delete-user.handler";

describe("DeleteUserHandler", () => {
  it("requires reassignment of active organizations", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: "Responsible",
          email: `${crypto.randomUUID()}@example.com`,
        },
      });
      await tx.organization.create({
        data: { name: "Organization", responsibleUserId: user.id },
      });
      await expect(
        new DeleteUserHandler(tx as PrismaService).handle(user.id),
      ).rejects.toThrow(ConflictException);
    });
  });
  it("soft-deletes the user and advances the token", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}@example.com`,
        },
      });
      await new DeleteUserHandler(tx as PrismaService).handle(user.id);
      await expect(
        tx.user.findUniqueOrThrow({ where: { id: user.id } }),
      ).resolves.toMatchObject({
        deletedAt: expect.any(Date),
        status: "INACTIVE",
        version: 1,
      });
    });
  });

  it("rejects a missing user", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteUserHandler(tx as PrismaService).handle("missing"),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("rejects an already deleted user", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: "Test User",
          email: `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}@example.com`,
          deletedAt: new Date(),
        },
      });
      await expect(
        new DeleteUserHandler(tx as PrismaService).handle(user.id),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

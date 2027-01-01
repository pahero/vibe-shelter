import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { RestoreOrganizationHandler } from "./restore-organization.handler";

describe("RestoreOrganizationHandler", () => {
  it("restores with a replacement responsible user", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "Former",
          deletedAt: new Date(),
        },
      });
      const replacement = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "Replacement",
        },
      });
      const org = await tx.organization.create({
        data: {
          name: "Group",
          responsibleUserId: user.id,
          deletedAt: new Date(),
        },
      });
      await new RestoreOrganizationHandler(tx as PrismaService).handle({
        id: org.id,
        responsibleUserId: replacement.id,
        actorUserId: replacement.id,
        isTest: false,
      });
      await expect(
        tx.organization.findUniqueOrThrow({ where: { id: org.id } }),
      ).resolves.toMatchObject({
        deletedAt: null,
        responsibleUserId: replacement.id,
        version: 1,
      });
      expect(
        await tx.auditEvent.count({ where: { organizationId: org.id } }),
      ).toBe(4);
    });
  });

  it("rejects restoration with an unavailable responsible user", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "Deleted",
          deletedAt: new Date(),
        },
      });
      const org = await tx.organization.create({
        data: {
          name: "Group",
          responsibleUserId: user.id,
          deletedAt: new Date(),
        },
      });
      await expect(
        new RestoreOrganizationHandler(tx as PrismaService).handle({
          id: org.id,
          actorUserId: user.id,
          isTest: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it("rejects restoration of a missing organization", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new RestoreOrganizationHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

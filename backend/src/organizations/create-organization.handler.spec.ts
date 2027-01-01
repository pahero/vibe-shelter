import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { CreateOrganizationHandler } from "./create-organization.handler";

describe("CreateOrganizationHandler", () => {
  it("creates an organization and advances the responsible user's version", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const result = await new CreateOrganizationHandler(
        tx as PrismaService,
      ).handle({
        name: "Group",
        responsibleUserId: user.id,
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.organization.findUniqueOrThrow({ where: { id: result.id } }),
      ).resolves.toMatchObject({ name: "Group", responsibleUserId: user.id });
      await expect(
        tx.user.findUniqueOrThrow({ where: { id: user.id } }),
      ).resolves.toMatchObject({ version: 1 });
      await expect(
        tx.auditEvent.findFirstOrThrow({
          where: { organizationId: result.id },
        }),
      ).resolves.toMatchObject({
        eventType: "organization_created",
        oldValue: null,
        newValue: null,
      });
    });
  });

  it("rejects an unavailable responsible user", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new CreateOrganizationHandler(tx as PrismaService).handle({
          name: "Group",
          responsibleUserId: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

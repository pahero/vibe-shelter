import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { DeleteOrganizationHandler } from "./delete-organization.handler";

describe("DeleteOrganizationHandler", () => {
  it("soft deletes and audits the organization", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      await new DeleteOrganizationHandler(tx as PrismaService).handle({
        id: org.id,
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.organization.findUniqueOrThrow({ where: { id: org.id } }),
      ).resolves.toMatchObject({ deletedAt: expect.any(Date), version: 1 });
      await expect(
        tx.auditEvent.findFirstOrThrow({ where: { organizationId: org.id } }),
      ).resolves.toMatchObject({
        eventType: "organization_deleted",
        oldValue: null,
        newValue: null,
      });
    });
  });

  it("rejects deletion of a missing organization", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteOrganizationHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

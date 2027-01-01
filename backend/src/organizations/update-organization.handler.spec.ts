import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { UpdateOrganizationHandler } from "./update-organization.handler";

describe("UpdateOrganizationHandler", () => {
  it("changes each field and audits the changes separately", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "Original",
        },
      });
      const replacement = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "Replacement",
        },
      });
      const org = await tx.organization.create({
        data: { name: "Before", responsibleUserId: user.id },
      });
      await new UpdateOrganizationHandler(tx as PrismaService).handle({
        id: org.id,
        name: "After",
        responsibleUserId: replacement.id,
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.organization.findUniqueOrThrow({ where: { id: org.id } }),
      ).resolves.toMatchObject({
        name: "After",
        responsibleUserId: replacement.id,
        version: 1,
      });
      expect(
        await tx.auditEvent.findMany({ where: { organizationId: org.id } }),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: "organization_name_changed",
            oldValue: "Before",
            newValue: "After",
          }),
          expect.objectContaining({
            eventType: "organization_responsible_user_changed",
            oldValue: "Original",
            newValue: "Replacement",
            relatedUserId: replacement.id,
          }),
        ]),
      );
    });
  });

  it("rejects updating an unavailable organization", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new UpdateOrganizationHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("accepts an unchanged organization without field audit events", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "User",
        },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      await new UpdateOrganizationHandler(tx as PrismaService).handle({
        id: org.id,
        name: "Group",
        responsibleUserId: user.id,
        actorUserId: user.id,
        isTest: false,
      });
      expect(
        await tx.auditEvent.count({ where: { organizationId: org.id } }),
      ).toBe(0);
    });
  });

  it("rejects an unavailable replacement", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      await expect(
        new UpdateOrganizationHandler(tx as PrismaService).handle({
          id: org.id,
          responsibleUserId: "missing",
          actorUserId: user.id,
          isTest: false,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});

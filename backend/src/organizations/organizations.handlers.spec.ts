import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { CreateOrganizationHandler } from "./create-organization.handler";
import { UpdateOrganizationHandler } from "./update-organization.handler";
import { DeleteOrganizationHandler } from "./delete-organization.handler";
import { RestoreOrganizationHandler } from "./restore-organization.handler";
import { GetOrganizationHandler } from "./get-organization.handler";
import { ListOrganizationsHandler } from "./list-organizations.handler";

describe("organization handlers", () => {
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

  it("returns an organization and its responsible user", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      await expect(
        new GetOrganizationHandler(tx as PrismaService).handle({
          id: org.id,
          isTest: false,
        }),
      ).resolves.toMatchObject({
        id: org.id,
        responsibleUser: { id: user.id },
      });
    });
  });

  it("does not return another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      await expect(
        new GetOrganizationHandler(tx as PrismaService).handle({
          id: org.id,
          isTest: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("lists only active organizations in the partition", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const org = await tx.organization.create({
        data: { name: "Group", responsibleUserId: user.id },
      });
      const deleted = await tx.organization.create({
        data: {
          name: "Deleted",
          responsibleUserId: user.id,
          deletedAt: new Date(),
        },
      });
      const other = await tx.organization.create({
        data: { name: "Other", responsibleUserId: user.id, isTest: true },
      });
      const result = await new ListOrganizationsHandler(
        tx as PrismaService,
      ).handle({ isTest: false });
      expect(result.map((item) => item.id)).toContain(org.id);
      expect(result.map((item) => item.id)).not.toContain(deleted.id);
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });

  it("includes deleted organizations only in the requested partition", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const active = await tx.organization.create({
        data: { name: "Active", responsibleUserId: user.id },
      });
      const deleted = await tx.organization.create({
        data: {
          name: "Deleted",
          responsibleUserId: user.id,
          deletedAt: new Date(),
        },
      });
      const other = await tx.organization.create({
        data: {
          name: "Other",
          responsibleUserId: user.id,
          isTest: true,
          deletedAt: new Date(),
        },
      });
      const result = await new ListOrganizationsHandler(
        tx as PrismaService,
      ).handle({ isTest: false, includeDeleted: true });
      expect(result.map((item) => item.id)).toEqual(
        expect.arrayContaining([active.id, deleted.id]),
      );
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });
});

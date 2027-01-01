import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { ListOrganizationsHandler } from "./list-organizations.handler";

describe("ListOrganizationsHandler", () => {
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

import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { GetOrganizationHandler } from "./get-organization.handler";

describe("GetOrganizationHandler", () => {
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
});

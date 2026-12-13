import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CreateVaccinationHandler } from "./create-vaccination.handler";

describe("CreateVaccinationHandler", () => {
  it("creates a vaccination, increments the cat version, and writes a value-free audit event", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          currentLocation: {
            create: { name: "Fixture location", isTest: true },
          },
          name: `Vax ${crypto.randomUUID()}`,
          isTest: true,
        },
      });
      const actor = await tx.user.create({
        data: {
          fullName: "Test User",
          email: `${crypto.randomUUID()}@example.com`,
        },
      });
      const result = await new CreateVaccinationHandler(
        tx as PrismaService,
      ).handle(
        cat.id,
        {
          type: "CORE",
          date: new Date("2026-01-01"),
          nextDueDate: null,
          vaccineName: "Core vaccine",
        },
        actor.id,
        true,
      );
      expect(result.id).toBeTruthy();
      await expect(
        tx.vaccination.findUniqueOrThrow({ where: { id: result.id } }),
      ).resolves.toMatchObject({
        catId: cat.id,
        createdByUserId: actor.id,
        updatedByUserId: actor.id,
        type: "CORE",
        date: new Date("2026-01-01"),
        nextDueDate: null,
        vaccineName: "Core vaccine",
      });
      await expect(
        tx.cat.findUniqueOrThrow({ where: { id: cat.id } }),
      ).resolves.toMatchObject({ version: 1 });
      await expect(
        tx.auditEvent.findFirstOrThrow({ where: { vaccinationId: result.id } }),
      ).resolves.toMatchObject({
        catId: cat.id,
        actorUserId: actor.id,
        isTest: true,
        eventType: "vaccination_created",
        oldValue: null,
        newValue: null,
      });
    });
  });

  it("rejects a missing cat", async () => {
    await runInTestTransaction(async (tx) => {
      const handler = new CreateVaccinationHandler(tx as PrismaService);
      await expect(
        handler.handle(
          "missing",
          {
            type: "OTHER",
            date: new Date("2026-01-01"),
            vaccineName: "Other",
          },
          "actor",
          false,
        ),
      ).rejects.toThrow(new NotFoundException("Cat not found"));
    });
  });

  it("rejects a deleted cat", async () => {
    await runInTestTransaction(async (tx) => {
      const handler = new CreateVaccinationHandler(tx as PrismaService);
      const cat = await tx.cat.create({
        data: {
          currentLocation: { create: { name: "Fixture location" } },
          name: `Deleted ${crypto.randomUUID()}`,
          deletedAt: new Date(),
        },
      });
      await expect(
        handler.handle(
          cat.id,
          {
            type: "OTHER",
            date: new Date("2026-01-01"),
            vaccineName: "Other",
          },
          "actor",
          false,
        ),
      ).rejects.toThrow(new NotFoundException("Cat not found"));
    });
  });

  it("does not create a reminder for a deleted user", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const user = await tx.user.create({
        data: {
          fullName: "User",
          email: `${crypto.randomUUID()}@example.com`,
          deletedAt: new Date(),
        },
      });
      await expect(
        new CreateVaccinationHandler(tx as PrismaService).handle(
          cat.id,
          {
            type: "CORE",
            date: new Date("2026-01-01"),
            vaccineName: "Core",
            nextDueDate: new Date("2027-01-02"),
            reminderDueAt: new Date("2026-12-31T07:00:00Z"),
          },
          user.id,
          false,
        ),
      ).rejects.toThrow(new NotFoundException("User not found"));
      expect(await tx.catTask.count({ where: { catId: cat.id } })).toBe(0);
    });
  });

  it("allows an inactive user to receive a vaccination reminder", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const user = await tx.user.create({
        data: {
          fullName: "User",
          email: `${crypto.randomUUID()}@example.com`,
          status: "INACTIVE",
        },
      });
      const result = await new CreateVaccinationHandler(
        tx as PrismaService,
      ).handle(
        cat.id,
        {
          type: "CORE",
          date: new Date("2026-01-01"),
          vaccineName: "Core",
          nextDueDate: new Date("2027-01-02"),
          reminderDueAt: new Date("2026-12-31T07:00:00Z"),
        },
        user.id,
        false,
      );
      const task = await tx.catTask.findFirstOrThrow({
        where: { vaccinationId: result.id },
        include: { receivers: true },
      });
      expect(task.receivers.map(({ userId }) => userId)).toEqual([user.id]);
      expect(
        (await tx.user.findUniqueOrThrow({ where: { id: user.id } })).version,
      ).toBe(1);
    });
  });

  it("creates a linked reminder for only the acting user", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: "Cat",
          currentLocation: { create: { name: "Location" } },
        },
      });
      const user = await tx.user.create({
        data: {
          fullName: "User",
          email: `${crypto.randomUUID()}@example.com`,
        },
      });
      const result = await new CreateVaccinationHandler(
        tx as PrismaService,
      ).handle(
        cat.id,
        {
          type: "CORE",
          date: new Date("2026-01-01"),
          vaccineName: "Core",
          nextDueDate: new Date("2027-01-02"),
          reminderDueAt: new Date("2026-12-31T07:00:00Z"),
        },
        user.id,
        false,
      );
      const task = await tx.catTask.findFirstOrThrow({
        where: { vaccinationId: result.id },
        include: { receivers: true },
      });
      expect(task).toMatchObject({
        catId: cat.id,
        dueDate: new Date("2026-12-31T07:00:00Z"),
        comment: "Vaccination due: Core",
      });
      expect(task.receivers.map(({ userId }) => userId)).toEqual([user.id]);
      expect(
        (await tx.cat.findUniqueOrThrow({ where: { id: cat.id } })).version,
      ).toBe(1);
      expect(
        await tx.auditEvent.count({
          where: { taskId: task.id, eventType: "task_created" },
        }),
      ).toBe(1);
    });
  });
});

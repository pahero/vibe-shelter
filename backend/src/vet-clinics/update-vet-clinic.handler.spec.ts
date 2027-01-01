import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { UpdateVetClinicHandler } from "./update-vet-clinic.handler";

describe("UpdateVetClinicHandler", () => {
  it("updates and audits each changed field", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const clinic = await tx.vetClinic.create({
        data: {
          name: "Old",
          email: "old@example.com",
          phone: "123",
          address: "Old street",
        },
      });
      await new UpdateVetClinicHandler(tx as PrismaService).handle({
        id: clinic.id,
        name: "New",
        email: null,
        phone: "456",
        address: "New street",
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.vetClinic.findUniqueOrThrow({ where: { id: clinic.id } }),
      ).resolves.toMatchObject({
        name: "New",
        email: null,
        phone: "456",
        address: "New street",
        version: 1,
      });
      expect(
        await tx.auditEvent.findMany({ where: { vetClinicId: clinic.id } }),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            eventType: "vet_clinic_name_changed",
            oldValue: "Old",
            newValue: "New",
          }),
          expect.objectContaining({
            eventType: "vet_clinic_email_changed",
            oldValue: "old@example.com",
            newValue: "",
          }),
          expect.objectContaining({
            eventType: "vet_clinic_phone_changed",
            oldValue: "123",
            newValue: "456",
          }),
          expect.objectContaining({
            eventType: "vet_clinic_address_changed",
            oldValue: "Old street",
            newValue: "New street",
          }),
        ]),
      );
    });
  });

  it("rejects updating a missing clinic", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new UpdateVetClinicHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("does not audit unchanged clinic fields", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: `${crypto.randomUUID()}@example.com`,
          fullName: "User",
        },
      });
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      await new UpdateVetClinicHandler(tx as PrismaService).handle({
        id: clinic.id,
        name: "Clinic",
        email: null,
        actorUserId: user.id,
        isTest: false,
      });
      expect(
        await tx.auditEvent.count({ where: { vetClinicId: clinic.id } }),
      ).toBe(0);
    });
  });
});

import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { CreateVetClinicHandler } from "./create-vet-clinic.handler";
import { UpdateVetClinicHandler } from "./update-vet-clinic.handler";
import { DeleteVetClinicHandler } from "./delete-vet-clinic.handler";
import { RestoreVetClinicHandler } from "./restore-vet-clinic.handler";
import { GetVetClinicHandler } from "./get-vet-clinic.handler";
import { ListVetClinicsHandler } from "./list-vet-clinics.handler";

describe("vet clinic handlers", () => {
  it("creates a clinic with optional fields and a creation audit", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const result = await new CreateVetClinicHandler(
        tx as PrismaService,
      ).handle({
        name: "Clinic",
        email: null,
        phone: "123",
        address: "Street",
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.vetClinic.findUniqueOrThrow({ where: { id: result.id } }),
      ).resolves.toMatchObject({
        name: "Clinic",
        email: null,
        phone: "123",
        address: "Street",
      });
      await expect(
        tx.auditEvent.findFirstOrThrow({ where: { vetClinicId: result.id } }),
      ).resolves.toMatchObject({
        eventType: "vet_clinic_created",
        oldValue: null,
        newValue: null,
      });
    });
  });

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

  it("deletes a clinic with an audit event", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      await new DeleteVetClinicHandler(tx as PrismaService).handle({
        id: clinic.id,
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.vetClinic.findUniqueOrThrow({ where: { id: clinic.id } }),
      ).resolves.toMatchObject({ deletedAt: expect.any(Date), version: 1 });
      await expect(
        tx.auditEvent.findFirstOrThrow({ where: { vetClinicId: clinic.id } }),
      ).resolves.toMatchObject({
        eventType: "vet_clinic_deleted",
        oldValue: null,
        newValue: null,
      });
    });
  });

  it("rejects deleting a missing clinic", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteVetClinicHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("restores a clinic with an audit event", async () => {
    await runInTestTransaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const clinic = await tx.vetClinic.create({
        data: { name: "Clinic", deletedAt: new Date() },
      });
      await new RestoreVetClinicHandler(tx as PrismaService).handle({
        id: clinic.id,
        actorUserId: user.id,
        isTest: false,
      });
      await expect(
        tx.vetClinic.findUniqueOrThrow({ where: { id: clinic.id } }),
      ).resolves.toMatchObject({ deletedAt: null, version: 1 });
      await expect(
        tx.auditEvent.findFirstOrThrow({ where: { vetClinicId: clinic.id } }),
      ).resolves.toMatchObject({
        eventType: "vet_clinic_restored",
        oldValue: null,
        newValue: null,
      });
    });
  });

  it("rejects restoring a missing clinic", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new RestoreVetClinicHandler(tx as PrismaService).handle({
          id: "missing",
          actorUserId: "missing",
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("returns an active clinic", async () => {
    await runInTestTransaction(async (tx) => {
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      await expect(
        new GetVetClinicHandler(tx as PrismaService).handle({
          id: clinic.id,
          isTest: false,
        }),
      ).resolves.toMatchObject({ id: clinic.id });
    });
  });

  it("hides another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      await expect(
        new GetVetClinicHandler(tx as PrismaService).handle({
          id: clinic.id,
          isTest: true,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  it("lists only active clinics in the partition", async () => {
    await runInTestTransaction(async (tx) => {
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      const deleted = await tx.vetClinic.create({
        data: { name: "Deleted", deletedAt: new Date() },
      });
      const other = await tx.vetClinic.create({
        data: { name: "Other", isTest: true },
      });
      const result = await new ListVetClinicsHandler(
        tx as PrismaService,
      ).handle({ isTest: false });
      expect(result.map((item) => item.id)).toContain(clinic.id);
      expect(result.map((item) => item.id)).not.toContain(deleted.id);
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });

  it("includes deleted clinics only in the requested partition", async () => {
    await runInTestTransaction(async (tx) => {
      const active = await tx.vetClinic.create({ data: { name: "Active" } });
      const deleted = await tx.vetClinic.create({
        data: { name: "Deleted", deletedAt: new Date() },
      });
      const other = await tx.vetClinic.create({
        data: { name: "Other", isTest: true, deletedAt: new Date() },
      });
      const result = await new ListVetClinicsHandler(
        tx as PrismaService,
      ).handle({ isTest: false, includeDeleted: true });
      expect(result.map((item) => item.id)).toEqual(
        expect.arrayContaining([active.id, deleted.id]),
      );
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });
});

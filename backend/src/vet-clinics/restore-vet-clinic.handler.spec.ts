import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { RestoreVetClinicHandler } from "./restore-vet-clinic.handler";

describe("RestoreVetClinicHandler", () => {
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
});

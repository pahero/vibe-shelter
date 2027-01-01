import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { DeleteVetClinicHandler } from "./delete-vet-clinic.handler";

describe("DeleteVetClinicHandler", () => {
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
});

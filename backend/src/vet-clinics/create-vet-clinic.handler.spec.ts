import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { CreateVetClinicHandler } from "./create-vet-clinic.handler";

describe("CreateVetClinicHandler", () => {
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
});

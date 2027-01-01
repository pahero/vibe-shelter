import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { GetVetClinicHandler } from "./get-vet-clinic.handler";

describe("GetVetClinicHandler", () => {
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
});

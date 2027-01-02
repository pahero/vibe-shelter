import { NotFoundException } from "@nestjs/common";
import { createTestTransaction } from "../test-utils/test-db";
import { GetVetClinicHandler } from "./get-vet-clinic.handler";

describe("GetVetClinicHandler", () => {
  it("returns an active clinic", async () => {
    await createTestTransaction(async (tx) => {
      const clinic = await tx.db.orm.public.VetClinic.create({ name: "Clinic" });
      await expect(
        new GetVetClinicHandler(tx).handle({
          id: clinic.id,
          isTest: false,
        }),
      ).resolves.toMatchObject({ id: clinic.id });
    });
  });

  it("hides another partition", async () => {
    await createTestTransaction(async (tx) => {
      const clinic = await tx.db.orm.public.VetClinic.create({
        name: "Clinic",
        isTest: true,
      });
      await expect(
        new GetVetClinicHandler(tx).handle({
          id: clinic.id,
          isTest: false,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

import { createTestTransaction } from "../test-utils/test-db";
import { ListVetClinicsHandler } from "./list-vet-clinics.handler";

describe("ListVetClinicsHandler", () => {
  it("lists only active clinics in the partition", async () => {
    await createTestTransaction(async (tx) => {
      const clinic = await tx.db.orm.public.VetClinic.create({ name: "Clinic" });
      const deleted = await tx.db.orm.public.VetClinic.create({
        name: "Deleted",
        deletedAt: new Date(),
      });
      const other = await tx.db.orm.public.VetClinic.create({
        name: "Other",
        isTest: true,
      });
      const result = await new ListVetClinicsHandler(tx).handle({
        isTest: false,
      });
      expect(result.map((item) => item.id)).toContain(clinic.id);
      expect(result.map((item) => item.id)).not.toContain(deleted.id);
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });

  it("includes deleted clinics only in the requested partition", async () => {
    await createTestTransaction(async (tx) => {
      const active = await tx.db.orm.public.VetClinic.create({ name: "Active" });
      const deleted = await tx.db.orm.public.VetClinic.create({
        name: "Deleted",
        deletedAt: new Date(),
      });
      const other = await tx.db.orm.public.VetClinic.create({
        name: "Other",
        isTest: true,
        deletedAt: new Date(),
      });
      const result = await new ListVetClinicsHandler(tx).handle({
        isTest: false,
        includeDeleted: true,
      });
      expect(result.map((item) => item.id)).toEqual(
        expect.arrayContaining([active.id, deleted.id]),
      );
      expect(result.map((item) => item.id)).not.toContain(other.id);
    });
  });
});

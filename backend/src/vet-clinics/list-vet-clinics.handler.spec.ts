import { PrismaService } from "../database/prisma.service";
import { runInTestTransaction } from "../test-utils/test-db";
import { ListVetClinicsHandler } from "./list-vet-clinics.handler";

describe("ListVetClinicsHandler", () => {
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

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import { CatPhotoUrlService } from "../cat-photo-url.service";
import { PermanentlyDeleteCatsHandler } from "./permanently-delete-cats.handler";

describe("PermanentlyDeleteCatsHandler", () => {
  const photoUrls = {
    deletePhoto: async () => undefined,
  } as unknown as CatPhotoUrlService;

  it("rejects empty ID lists", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new PermanentlyDeleteCatsHandler(tx as PrismaService, photoUrls).handle(
          [" "],
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it("rejects batches larger than 100", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new PermanentlyDeleteCatsHandler(tx as PrismaService, photoUrls).handle(
          Array.from({ length: 101 }, (_, index) => `id-${index}`),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it("does not partially delete when any ID is missing", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: `Purge ${crypto.randomUUID()}`,
          currentLocation: {
            create: { name: `Purge location ${crypto.randomUUID()}` },
          },
        },
      });
      const handler = new PermanentlyDeleteCatsHandler(
        tx as PrismaService,
        photoUrls,
      );
      await expect(handler.handle([cat.id, "missing-cat-id"])).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        tx.cat.findUnique({ where: { id: cat.id } }),
      ).resolves.not.toBeNull();
    });
  });

  it("permanently deletes cats and their restrictive flight assignments", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: `Purge ${crypto.randomUUID()}`,
          currentLocation: {
            create: { name: `Purge location ${crypto.randomUUID()}` },
          },
        },
      });
      const flight = await tx.flight.create({
        data: {
          date: new Date(),
          airport: "LCA",
          flightNumber: "TEST",
          flightParent: "Test flight",
        },
      });
      const assignment = await tx.flightCatAssignment.create({
        data: { catId: cat.id, flightId: flight.id },
      });
      const handler = new PermanentlyDeleteCatsHandler(
        tx as PrismaService,
        photoUrls,
      );
      await expect(handler.handle([cat.id, cat.id])).resolves.toEqual({
        deletedCount: 1,
      });
      await expect(
        tx.cat.findUnique({ where: { id: cat.id } }),
      ).resolves.toBeNull();
      await expect(
        tx.flightCatAssignment.findUnique({ where: { id: assignment.id } }),
      ).resolves.toBeNull();
      await tx.flight.delete({ where: { id: flight.id } });
    });
  });

  it("does not delete cats with a standalone account transaction", async () => {
    await runInTestTransaction(async (tx) => {
      const cat = await tx.cat.create({
        data: {
          name: `Transaction ${crypto.randomUUID()}`,
          currentLocation: { create: { name: "Transaction location" } },
        },
      });
      const user = await tx.user.create({
        data: { email: `${crypto.randomUUID()}@example.com`, fullName: "User" },
      });
      const organization = await tx.organization.create({
        data: { name: "Organization", responsibleUserId: user.id },
      });
      const clinic = await tx.vetClinic.create({ data: { name: "Clinic" } });
      const transaction = await tx.catTransaction.create({
        data: {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: user.id,
          description: "Treatment",
          quantity: 1,
          unitPrice: 10,
          total: 10,
        },
      });
      await expect(
        new PermanentlyDeleteCatsHandler(tx as PrismaService, photoUrls).handle(
          [cat.id],
        ),
      ).rejects.toThrow(ConflictException);
      await expect(
        tx.catTransaction.findUnique({ where: { id: transaction.id } }),
      ).resolves.not.toBeNull();
      await expect(
        tx.cat.findUnique({ where: { id: cat.id } }),
      ).resolves.not.toBeNull();
    });
  });
});

import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CatPhotoUrlService } from "../../cats/cat-photo-url.service";
import { PrismaService } from "../../database/prisma.service";
import { getS3Client, runInTestTransaction } from "../../test-utils/test-db";
import { createFlightFixture } from "../flight-test-fixtures";
import { ListFlightPhotosHandler } from "./list-flight-photos.handler";

describe("ListFlightPhotosHandler", () => {
  const s3 = getS3Client();
  const storage = new CatPhotoUrlService(
    new ConfigService({
      s3: { bucketName: `flight-photos-${crypto.randomUUID()}` },
    }),
    s3,
  );

  afterAll(() => s3.destroy());

  it("lists active photos chronologically and uses the full URL when no preview exists", async () => {
    await runInTestTransaction(async (tx) => {
      const flight = await createFlightFixture(tx, { isTest: true });
      const recent = await tx.flightPhoto.create({
        data: {
          flightId: flight.id,
          key: "full.jpg",
          previewKey: "preview.jpg",
          createdAt: new Date("2026-10-16"),
        },
      });
      const legacy = await tx.flightPhoto.create({
        data: {
          flightId: flight.id,
          key: "legacy.jpg",
          createdAt: new Date("2026-10-15"),
        },
      });
      await tx.flightPhoto.create({
        data: {
          flightId: flight.id,
          key: "deleted.jpg",
          deletedAt: new Date(),
        },
      });
      const photos = await new ListFlightPhotosHandler(
        tx as PrismaService,
        storage,
      ).handle(flight.id, true);
      expect(photos).toEqual([
        {
          id: legacy.id,
          flightId: flight.id,
          url: expect.stringContaining("legacy.jpg"),
          fullUrl: expect.stringContaining("legacy.jpg"),
          createdAt: legacy.createdAt.toISOString(),
        },
        {
          id: recent.id,
          flightId: flight.id,
          url: expect.stringContaining("preview.jpg"),
          fullUrl: expect.stringContaining("full.jpg"),
          createdAt: recent.createdAt.toISOString(),
        },
      ]);
      expect(photos[0].url).toBe(photos[0].fullUrl);
    });
  });

  it("rejects a blank flight ID", async () => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new ListFlightPhotosHandler(tx as PrismaService, storage).handle(
          " ",
          true,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it("does not list photos from another partition", async () => {
    await runInTestTransaction(async (tx) => {
      const flight = await createFlightFixture(tx, { isTest: true });
      await expect(
        new ListFlightPhotosHandler(tx as PrismaService, storage).handle(
          flight.id,
          false,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

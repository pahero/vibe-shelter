import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import sharp from "sharp";
import { CatPhotoUrlService } from "../../cats/cat-photo-url.service";
import { PrismaService } from "../../database/prisma.service";
import {
  createBucket,
  deleteBucket,
  getS3Client,
  runInTestTransaction,
} from "../../test-utils/test-db";
import {
  createFlightFixture,
  createFlightTestActor,
} from "../flight-test-fixtures";
import { AddFlightPhotoHandler } from "./add-flight-photo.handler";

describe("AddFlightPhotoHandler", () => {
  const s3 = getS3Client();
  const storageWithoutBucket = new CatPhotoUrlService(new ConfigService(), s3);
  const upload = {
    buffer: Buffer.from("image"),
    mimetype: "image/png",
    originalname: "flight.png",
  };

  afterAll(() => s3.destroy());

  it("stores image variants, returns their URLs, and audits the creation", async () => {
    const bucket = await createBucket("flight-photo", s3);
    try {
      await runInTestTransaction(async (tx) => {
        const storage = new CatPhotoUrlService(
          new ConfigService({ s3: { bucketName: bucket } }),
          s3,
        );
        const flight = await createFlightFixture(tx, { isTest: true });
        const actor = await createFlightTestActor(tx);
        const buffer = await sharp({
          create: { width: 20, height: 20, channels: 3, background: "#ffffff" },
        })
          .png()
          .toBuffer();
        const result = await new AddFlightPhotoHandler(
          tx as PrismaService,
          storage,
        ).handle(flight.id, { ...upload, buffer }, actor.id, true);
        const photo = await tx.flightPhoto.findUniqueOrThrow({
          where: { id: result.id },
        });
        expect(result).toEqual({
          id: photo.id,
          flightId: flight.id,
          url: expect.stringContaining(photo.previewKey!),
          fullUrl: expect.stringContaining(photo.key),
          createdAt: photo.createdAt.toISOString(),
        });
        const objects = await storage.listPhotoObjects(`flights/${flight.id}/`);
        expect(objects.map(({ key }) => key).sort()).toEqual(
          [photo.key, photo.previewKey].sort(),
        );
        expect(
          (await tx.flight.findUniqueOrThrow({ where: { id: flight.id } }))
            .concurrencyToken,
        ).not.toBe(flight.concurrencyToken);
        await expect(
          tx.auditEvent.findMany({ where: { flightPhotoId: photo.id } }),
        ).resolves.toEqual([
          expect.objectContaining({
            eventType: "flight_photo_created",
            flightId: flight.id,
            actorUserId: actor.id,
            oldValue: null,
            newValue: null,
          }),
        ]);
      });
    } finally {
      await deleteBucket(bucket, s3);
    }
  });

  it.each([
    [" ", upload, "Flight ID is required"],
    ["flight", undefined, "Photo file is required"],
    [
      "flight",
      { ...upload, buffer: Buffer.alloc(0) },
      "Photo file is required",
    ],
    [
      "flight",
      { ...upload, mimetype: "text/plain" },
      "Only image files are supported",
    ],
  ] as const)(
    "rejects an invalid upload (%#)",
    async (flightId, photo, message) => {
      await runInTestTransaction(async (tx) => {
        await expect(
          new AddFlightPhotoHandler(
            tx as PrismaService,
            storageWithoutBucket,
          ).handle(flightId, photo, "actor", true),
        ).rejects.toThrow(new BadRequestException(message));
      });
    },
  );

  it("rejects a flight from another partition before uploading", async () => {
    await runInTestTransaction(async (tx) => {
      const flight = await createFlightFixture(tx, { isTest: true });
      await expect(
        new AddFlightPhotoHandler(
          tx as PrismaService,
          storageWithoutBucket,
        ).handle(flight.id, upload, "actor", false),
      ).rejects.toThrow(NotFoundException);
    });
  });
});

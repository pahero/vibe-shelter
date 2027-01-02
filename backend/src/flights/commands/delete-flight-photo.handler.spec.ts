import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { runInTestTransaction } from "../../test-utils/test-db";
import {
  createFlightFixture,
  createFlightTestActor,
} from "../flight-test-fixtures";
import { DeleteFlightPhotoHandler } from "./delete-flight-photo.handler";

describe("DeleteFlightPhotoHandler", () => {
  it("soft deletes the photo, updates both tokens, and audits the deletion", async () => {
    await runInTestTransaction(async (tx) => {
      const flight = await createFlightFixture(tx, { isTest: true });
      const actor = await createFlightTestActor(tx);
      const photo = await tx.flightPhoto.create({
        data: { flightId: flight.id, key: "photo.jpg" },
      });
      await new DeleteFlightPhotoHandler(tx as PrismaService).handle(
        flight.id,
        photo.id,
        actor.id,
        true,
      );
      const deleted = await tx.flightPhoto.findUniqueOrThrow({
        where: { id: photo.id },
      });
      expect(deleted).toMatchObject({
        deletedAt: expect.any(Date),
        key: photo.key,
      });
      expect(deleted.concurrencyToken).not.toBe(photo.concurrencyToken);
      expect(
        (await tx.flight.findUniqueOrThrow({ where: { id: flight.id } }))
          .concurrencyToken,
      ).not.toBe(flight.concurrencyToken);
      await expect(
        tx.auditEvent.findMany({ where: { flightPhotoId: photo.id } }),
      ).resolves.toEqual([
        expect.objectContaining({
          eventType: "flight_photo_deleted",
          flightId: flight.id,
          actorUserId: actor.id,
          oldValue: null,
          newValue: null,
        }),
      ]);
    });
  });

  it.each([
    [" ", "photo", "Flight ID is required"],
    ["flight", " ", "Photo ID is required"],
  ])("rejects a blank ID (%#)", async (flightId, photoId, message) => {
    await runInTestTransaction(async (tx) => {
      await expect(
        new DeleteFlightPhotoHandler(tx as PrismaService).handle(
          flightId,
          photoId,
          "actor",
          true,
        ),
      ).rejects.toThrow(new BadRequestException(message));
    });
  });

  it.each(["flight", "photo"] as const)(
    "rejects a missing %s",
    async (missing) => {
      await runInTestTransaction(async (tx) => {
        const flight = await createFlightFixture(tx, { isTest: true });
        await expect(
          new DeleteFlightPhotoHandler(tx as PrismaService).handle(
            missing === "flight" ? "missing" : flight.id,
            "missing",
            "actor",
            true,
          ),
        ).rejects.toThrow(
          new NotFoundException(
            missing === "flight" ? "Flight not found" : "Photo not found",
          ),
        );
      });
    },
  );
});

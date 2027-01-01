import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import request from "supertest";
import * as bcrypt from "bcrypt";
import sharp from "sharp";
import { generateIntegrationTestConfig } from "@/test-utils/test-configuration";
import { PrismaClient } from "@prisma/client";
import { AppModule } from "@/app.module";
import { setupApp } from "@/app.setup";
import {
  getGarageTestConnection,
  getIntegrationTestDatabaseUrl,
  getIntegrationTestS3Bucket,
} from "@/test-utils/test-db-env";
import { SendDueTaskNotificationsHandler } from "@/cats/tasks/send-due-task-notifications.handler";
import { PushNotificationService } from "@/cats/tasks/push-notification.service";
import { PrismaService } from "@/database/prisma.service";

describe("Cats endpoints", () => {
  let app: INestApplication;
  let moduleRef: TestingModule;
  let prisma: PrismaClient;
  let authAgent: ReturnType<typeof request.agent>;
  let authUser: { id: string; email: string; isTest: boolean };

  beforeAll(async () => {
    const databaseUrl = getIntegrationTestDatabaseUrl();
    const s3Bucket = getIntegrationTestS3Bucket();
    const s3 = getGarageTestConnection();
    moduleRef = await Test.createTestingModule({
      imports: [
        AppModule,
        ConfigModule.forRoot({
          load: [
            generateIntegrationTestConfig(
              databaseUrl,
              s3.endpoint,
              s3.accessKey,
              s3.secretAccessKey,
              s3Bucket,
            ),
          ],
          isGlobal: true,
        }),
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = await app.resolve(PrismaClient);
    const auth = await createAuthenticatedAgent(app, prisma);
    authAgent = auth.agent;
    authUser = auth.user;
  });

  it("restricts cat transactions to admins and owners and paginates exact balances", async () => {
    const admin = await createAuthenticatedAgent(app, prisma, false, "ADMIN");
    const owner = await createAuthenticatedAgent(app, prisma, false, "OWNER");
    const staff = await createAuthenticatedAgent(app, prisma, false, "STAFF");
    const viewer = await createAuthenticatedAgent(app, prisma, false, "VIEWER");
    const testAdmin = await createAuthenticatedAgent(
      app,
      prisma,
      true,
      "ADMIN",
    );
    const cat = await createCat(prisma, { name: unique("transaction-cat") });
    const organization = await prisma.organization.create({
      data: {
        name: unique("transaction-org"),
        responsibleUserId: admin.user.id,
      },
    });
    const clinic = await prisma.vetClinic.create({
      data: { name: unique("transaction-clinic") },
    });
    await prisma.catTransaction.createMany({
      data: [
        {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: admin.user.id,
          description: "Expense",
          quantity: 1,
          unitPrice: "0.10",
          total: "0.10",
        },
        {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: admin.user.id,
          description: "Credit",
          quantity: 1,
          unitPrice: "-0.03",
          total: "-0.03",
        },
        {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: admin.user.id,
          description: "Deleted",
          quantity: 1,
          unitPrice: 50,
          total: 50,
          deletedAt: new Date(),
        },
      ],
    });
    const path = `/api/cats/${cat.id}/transactions`;
    await request(app.getHttpServer()).get(path).expect(401);
    await staff.agent.get(path).expect(403);
    await viewer.agent.get(path).expect(403);
    await testAdmin.agent.get(path).expect(404);
    await admin.agent
      .get(`${path}?skip=0&limit=1`)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          total: 2,
          balance: "0.07",
          skip: 0,
          limit: 1,
          organizationBalances: [
            {
              organizationId: organization.id,
              organizationName: organization.name,
              balance: "0.07",
            },
          ],
        });
        expect(body.data).toHaveLength(1);
      });
    await owner.agent
      .get(`${path}?skip=1&limit=1`)
      .expect(200)
      .expect(({ body }) => expect(body.data).toHaveLength(1));
    await admin.agent.get(`${path}?limit=101`).expect(400);
    await admin.agent.get(`${path}?skip=-1`).expect(400);
  });

  it("restricts shelter-management mutations to Admins and Owners", async () => {
    const staff = await createAuthenticatedAgent(app, prisma, false, "STAFF");
    await staff.agent
      .post("/api/locations")
      .send({ name: unique("guard-location") })
      .expect(403);
    await staff.agent
      .patch("/api/locations/missing")
      .send({ name: unique("guard-location") })
      .expect(403);
    await staff.agent.delete("/api/locations/missing").expect(403);
    await staff.agent
      .post("/api/cats/tags")
      .send({ name: unique("guard-tag"), color: "#ffffff" })
      .expect(403);
    await staff.agent
      .patch("/api/cats/tags/missing")
      .send({ name: "blocked" })
      .expect(403);
    await staff.agent.delete("/api/cats/tags/missing").expect(403);
    await staff.agent
      .post("/api/cats/archiving-reasons")
      .send({ name: unique("guard-reason") })
      .expect(403);
    await staff.agent
      .patch("/api/cats/archiving-reasons/missing")
      .send({ name: "blocked" })
      .expect(403);
    await staff.agent
      .delete("/api/cats/archiving-reasons/missing")
      .send({})
      .expect(403);
  });

  it("allows viewers to complete only reminders assigned to them", async () => {
    const viewer = await createAuthenticatedAgent(app, prisma, false, "VIEWER");
    const other = await createAuthenticatedAgent(app, prisma, false, "VIEWER");
    const cat = await createCat(prisma, { name: unique("viewer-reminders") });
    const task = await prisma.catTask.create({
      data: {
        catId: cat.id,
        comment: "Viewer reminder",
        dueDate: new Date(),
        receivers: { create: { userId: viewer.user.id } },
      },
    });
    await other.agent.post(`/api/cats/tasks/${task.id}/complete`).expect(404);
    await viewer.agent.patch(`/api/cats/tasks/${task.id}`).send({}).expect(403);
    await viewer.agent.delete(`/api/cats/tasks/${task.id}`).expect(403);
    await viewer.agent.post(`/api/cats/tasks/${task.id}/complete`).expect(201);
    await viewer.agent.post(`/api/cats/tasks/${task.id}/reopen`).expect(403);
  });

  it.each(["ADMIN", "OWNER"] as const)(
    "allows %s to complete and reopen another user's reminder",
    async (role) => {
      const actor = await createAuthenticatedAgent(app, prisma, false, role);
      const staff = await createAuthenticatedAgent(app, prisma, false, "STAFF");
      const cat = await createCat(prisma, { name: unique("admin-reminder") });
      const task = await prisma.catTask.create({
        data: {
          catId: cat.id,
          comment: "Another user's reminder",
          dueDate: new Date(),
          receivers: { create: { userId: authUser.id } },
        },
      });
      await staff.agent.post(`/api/cats/tasks/${task.id}/complete`).expect(404);
      await actor.agent.post(`/api/cats/tasks/${task.id}/complete`).expect(201);
      await staff.agent.post(`/api/cats/tasks/${task.id}/reopen`).expect(404);
      await actor.agent.post(`/api/cats/tasks/${task.id}/reopen`).expect(201);
      const testCat = await prisma.cat.create({
        data: {
          name: unique("admin-other-partition"),
          isTest: true,
          currentLocation: {
            create: { name: unique("test-location"), isTest: true },
          },
        },
      });
      const testTask = await prisma.catTask.create({
        data: {
          catId: testCat.id,
          comment: "Other partition",
          dueDate: new Date(),
        },
      });
      await actor.agent
        .post(`/api/cats/tasks/${testTask.id}/complete`)
        .expect(404);
    },
  );

  it("allows only Owners to invoke permanent cat deletion", async () => {
    const staff = await createAuthenticatedAgent(app, prisma, false, "STAFF");
    const admin = await createAuthenticatedAgent(app, prisma, false, "ADMIN");
    await staff.agent
      .delete("/api/cats/permanent")
      .send({ ids: ["missing"] })
      .expect(403);
    await admin.agent
      .delete("/api/cats/permanent")
      .send({ ids: ["missing"] })
      .expect(403);
    await authAgent.delete("/api/cats/permanent").send({ ids: [] }).expect(400);
  });

  afterAll(async () => {
    await app?.close();
  });

  it("POST /api/cats creates a cat card", async () => {
    const location = await createLocation(prisma, "post");
    const name = unique("Mila");
    const response = await authAgent
      .post("/api/cats")
      .send({
        name,
        sex: "FEMALE",
        sterilizationStatus: "STERILIZED",
        currentLocationId: location.id,
        passport: true,
        sponsorName: "Mila Sponsor",
        nameNumber: 12,
        adopterName: "Jane Doe",
        adopterAddress: "5 Main Street",
        felvFivTestDone: true,
      })
      .expect(201);

    expect(response.body.name).toBe(name);
    expect(response.body.currentLocationName).toBe(location.name);
    expect(response.body.primaryPhotoUrl).toBeNull();
    expect(response.body.primaryPhotoKey).toBeUndefined();
    expect(response.body).toMatchObject({
      passport: true,
      sponsorName: "Mila Sponsor",
      nameNumber: 12,
      adopterName: "Jane Doe",
      adopterAddress: "5 Main Street",
      felvFivTestDone: true,
    });
    const stored = await (prisma as any).cat.findUnique({
      where: { id: response.body.id },
    });
    expect(stored.createdByUserId).toBe(authUser.id);
    expect(response.body.isTest).toBe(false);
    expect(stored.isTest).toBe(false);
    const history = await authAgent
      .get(`/api/cats/${response.body.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "cat_created",
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
      ]),
    );
  });

  it("POST /api/push-subscriptions saves a device subscription and DELETE removes it", async () => {
    const endpoint = `https://push.example.test/${crypto.randomUUID()}`;
    const subscription = {
      endpoint,
      p256dh: "test-public-key",
      auth: "test-auth-secret",
    };

    await authAgent
      .post("/api/push-subscriptions")
      .send(subscription)
      .expect(204);
    await expect(
      prisma.pushSubscription.findUnique({ where: { endpoint } }),
    ).resolves.toMatchObject({ endpoint, userId: authUser.id });

    await authAgent
      .delete("/api/push-subscriptions")
      .send({ endpoint })
      .expect(204);
    await expect(
      prisma.pushSubscription.findUnique({ where: { endpoint } }),
    ).resolves.toBeNull();
  });

  it("allows viewers to manage their own subscriptions, notifications and favorites", async () => {
    const viewer = await createAuthenticatedAgent(app, prisma, false, "VIEWER");
    const other = await createAuthenticatedAgent(app, prisma, false, "VIEWER");
    const endpoint = `https://push.example.test/${crypto.randomUUID()}`;
    await viewer.agent
      .post("/api/push-subscriptions")
      .send({
        endpoint,
        p256dh: "test-public-key",
        auth: "test-auth-secret",
      })
      .expect(204);
    await other.agent
      .delete("/api/push-subscriptions")
      .send({ endpoint })
      .expect(204);
    expect(
      await prisma.pushSubscription.findUnique({ where: { endpoint } }),
    ).toMatchObject({ userId: viewer.user.id });
    await viewer.agent
      .delete("/api/push-subscriptions")
      .send({ endpoint })
      .expect(204);
    expect(
      await prisma.pushSubscription.findUnique({ where: { endpoint } }),
    ).toBeNull();

    const cat = await createCat(prisma, { name: unique("viewer-favorite") });
    await viewer.agent
      .post(`/api/cats/${cat.id}/favorite`)
      .expect(201)
      .expect(({ body }) => expect(body.favorite).toBe(true));
    expect(
      await prisma.catFavorite.findUnique({
        where: { userId_catId: { userId: viewer.user.id, catId: cat.id } },
      }),
    ).not.toBeNull();
    await viewer.agent
      .post(`/api/cats/${cat.id}/favorite`)
      .expect(201)
      .expect(({ body }) => expect(body.favorite).toBe(false));

    const treatment = await prisma.catTreatment.create({
      data: {
        catId: cat.id,
        createdByUserId: authUser.id,
        shortName: "Viewer event",
        startDate: new Date(),
        dosesPerDay: 1,
      },
    });
    const notification = await prisma.taskNotification.create({
      data: { treatmentId: treatment.id, userId: viewer.user.id },
    });
    await other.agent
      .delete(`/api/notifications/${notification.id}`)
      .expect(404);
    await viewer.agent
      .delete(`/api/notifications/${notification.id}`)
      .expect(204);
    expect(
      await prisma.taskNotification.findUniqueOrThrow({
        where: { id: notification.id },
      }),
    ).toMatchObject({ deletedAt: expect.any(Date), version: 1 });
    await viewer.agent
      .delete(`/api/notifications/${notification.id}`)
      .expect(404);
  });

  it("numbers matching cats and supports editing a cat name number", async () => {
    const name = unique("Tom");
    const location = await authAgent
      .post("/api/locations")
      .send({ name: unique("cat-location") })
      .expect(201);
    const first = await authAgent
      .post("/api/cats")
      .send({
        name,
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        currentLocationId: location.body.id,
      })
      .expect(201);
    const second = await authAgent
      .post("/api/cats")
      .send({
        name,
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        currentLocationId: location.body.id,
      })
      .expect(201);

    expect(first.body.nameNumber).toBe(1);
    expect(second.body.nameNumber).toBe(2);
    await authAgent
      .patch(`/api/cats/${second.body.id}/name-number`)
      .send({ nameNumber: 1 })
      .expect(409);
    await authAgent
      .patch(`/api/cats/${second.body.id}/name-number`)
      .send({ nameNumber: 5 })
      .expect(200);
    const card = await authAgent
      .get(`/api/cats/${second.body.id}/card`)
      .expect(200);
    expect(card.body.nameNumber).toBe(5);
  });

  it("isolates cats and locations by authenticated user test status", async () => {
    const regularAuth = await createAuthenticatedAgent(app, prisma, false);
    const testAuth = await createAuthenticatedAgent(app, prisma, true);

    const regularLocation = await regularAuth.agent
      .post("/api/locations")
      .send({
        name: unique("regular-location"),
        ownerIds: [regularAuth.user.id],
      })
      .expect(201);
    const testLocation = await testAuth.agent
      .post("/api/locations")
      .send({ name: unique("test-location"), ownerIds: [testAuth.user.id] })
      .expect(201);

    const regularLocationDetails = await regularAuth.agent
      .get(`/api/locations/${regularLocation.body.id}`)
      .expect(200);
    const testLocationDetails = await testAuth.agent
      .get(`/api/locations/${testLocation.body.id}`)
      .expect(200);
    expect(regularLocationDetails.body.isTest).toBe(false);
    expect(testLocationDetails.body.isTest).toBe(true);

    const regularCat = await regularAuth.agent
      .post("/api/cats")
      .send({
        name: unique("regular-cat"),
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        currentLocationId: regularLocation.body.id,
      })
      .expect(201);
    const testCat = await testAuth.agent
      .post("/api/cats")
      .send({
        name: unique("test-cat"),
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        currentLocationId: testLocation.body.id,
      })
      .expect(201);

    expect(regularCat.body.isTest).toBe(false);
    expect(testCat.body.isTest).toBe(true);

    const regularLocations = await regularAuth.agent
      .get("/api/locations")
      .query({ ownerId: regularAuth.user.id })
      .expect(200);
    const testLocations = await testAuth.agent
      .get("/api/locations")
      .query({ ownerId: testAuth.user.id })
      .expect(200);
    expect(
      regularLocations.body.data.map((location: { id: string }) => location.id),
    ).toContain(regularLocation.body.id);
    expect(
      regularLocations.body.data.map((location: { id: string }) => location.id),
    ).not.toContain(testLocation.body.id);
    expect(
      testLocations.body.data.map((location: { id: string }) => location.id),
    ).toContain(testLocation.body.id);
    expect(
      testLocations.body.data.map((location: { id: string }) => location.id),
    ).not.toContain(regularLocation.body.id);

    const regularCats = await regularAuth.agent
      .get("/api/cats")
      .query({ search: regularCat.body.name })
      .expect(200);
    const testCats = await testAuth.agent
      .get("/api/cats")
      .query({ search: testCat.body.name })
      .expect(200);
    expect(
      regularCats.body.data.map((cat: { id: string }) => cat.id),
    ).toContain(regularCat.body.id);
    expect(
      regularCats.body.data.map((cat: { id: string }) => cat.id),
    ).not.toContain(testCat.body.id);
    expect(testCats.body.data.map((cat: { id: string }) => cat.id)).toContain(
      testCat.body.id,
    );
    expect(
      testCats.body.data.map((cat: { id: string }) => cat.id),
    ).not.toContain(regularCat.body.id);

    const regularAuditEvent = await prisma.auditEvent.findFirstOrThrow({
      where: { catId: regularCat.body.id, eventType: "cat_created" },
    });
    const testAuditEvent = await prisma.auditEvent.findFirstOrThrow({
      where: { catId: testCat.body.id, eventType: "cat_created" },
    });
    expect(regularAuditEvent.isTest).toBe(false);
    expect(testAuditEvent.isTest).toBe(true);

    const regularManagementHistory = await regularAuth.agent
      .get("/api/cats/history")
      .query({ catId: regularCat.body.id })
      .expect(200);
    const testManagementHistory = await testAuth.agent
      .get("/api/cats/history")
      .query({ catId: testCat.body.id })
      .expect(200);
    expect(
      regularManagementHistory.body.data.map(
        (event: { catId: string }) => event.catId,
      ),
    ).toContain(regularCat.body.id);
    expect(
      testManagementHistory.body.data.map(
        (event: { catId: string }) => event.catId,
      ),
    ).toContain(testCat.body.id);

    await regularAuth.agent
      .get(`/api/locations/${testLocation.body.id}`)
      .expect(404);
    await testAuth.agent
      .get(`/api/cats/${regularCat.body.id}/card`)
      .expect(404);
    await regularAuth.agent
      .patch(`/api/cats/${regularCat.body.id}`)
      .send({ currentLocationId: testLocation.body.id })
      .expect(404);
  });

  it("PUT /api/cats/:id/primary-photo uploads photo data and updates the cat card", async () => {
    const cat = await createCat(prisma, { name: unique("photo") });

    const response = await authAgent
      .put(`/api/cats/${cat.id}/primary-photo`)
      .attach("photo", Buffer.from("fake image bytes"), {
        filename: "mila portrait.jpg",
        contentType: "image/jpeg",
      })
      .expect(200);

    expect(response.body.primaryPhotoUrl).toContain(`cats/${cat.id}/photos/`);
    expect(response.body.primaryPhotoUrl).toContain("mila-portrait.jpg");
    expect(response.body.primaryPhotoKey).toBeUndefined();
  });

  it("manages cat gallery photo endpoints", async () => {
    const cat = await createCat(prisma, { name: unique("gallery") });

    const first = await authAgent
      .post(`/api/cats/${cat.id}/photos`)
      .attach("photo", Buffer.from("first image bytes"), {
        filename: "first.jpg",
        contentType: "image/jpeg",
      })
      .expect(201);
    const second = await authAgent
      .post(`/api/cats/${cat.id}/photos`)
      .attach("photo", Buffer.from("second image bytes"), {
        filename: "second.jpg",
        contentType: "image/jpeg",
      })
      .expect(201);

    expect(first.body.isPrimary).toBe(true);
    expect(second.body.isPrimary).toBe(false);

    const list = await authAgent.get(`/api/cats/${cat.id}/photos`).expect(200);
    expect(list.body).toHaveLength(2);

    const primary = await authAgent
      .put(`/api/cats/${cat.id}/photos/${second.body.id}/primary`)
      .send({ positionY: 25 })
      .expect(200);
    expect(primary.body.primaryPhotoUrl).toContain("second.jpg");
    expect(primary.body.primaryPhotoPositionY).toBe(25);
    const primaryPhotoAudit = await prisma.auditEvent.findFirst({
      where: { catId: cat.id, eventType: "primary_photo_changed" },
    });
    expect(primaryPhotoAudit).toMatchObject({
      photoId: second.body.id,
      oldValue: "first.jpg",
      newValue: "second.jpg",
    });
    const auditCountBeforePositionChange = await prisma.auditEvent.count({
      where: { catId: cat.id, eventType: "primary_photo_changed" },
    });
    const repositioned = await authAgent
      .put(`/api/cats/${cat.id}/photos/${second.body.id}/primary`)
      .send({ positionY: 40 })
      .expect(200);
    expect(repositioned.body.primaryPhotoPositionY).toBe(40);
    await expect(
      prisma.auditEvent.count({
        where: { catId: cat.id, eventType: "primary_photo_changed" },
      }),
    ).resolves.toBe(auditCountBeforePositionChange);
    await authAgent
      .put(`/api/cats/${cat.id}/photos/${second.body.id}/primary`)
      .send({ positionY: 101 })
      .expect(400);

    const afterDelete = await authAgent
      .delete(`/api/cats/${cat.id}/photos/${second.body.id}`)
      .expect(200);
    expect(afterDelete.body.primaryPhotoUrl).toContain("first.jpg");
  });

  it.each([
    { filename: "clip.mp4", contentType: "video/mp4" },
    { filename: "clip.webm", contentType: "video/webm" },
    { filename: "clip.mov", contentType: "video/quicktime" },
  ])(
    "uploads and lists $contentType gallery media",
    async ({ filename, contentType }) => {
      const cat = await createCat(prisma, { name: unique("video-gallery") });
      const uploaded = await authAgent
        .post(`/api/cats/${cat.id}/photos`)
        .attach("photo", Buffer.from("video bytes"), { filename, contentType })
        .expect(201);

      expect(uploaded.body).toMatchObject({
        mediaType: "video",
        catId: cat.id,
      });
      expect(uploaded.body.fullUrl).toContain(filename);
      expect(uploaded.body.url).toBe(uploaded.body.fullUrl);
      const listed = await authAgent
        .get(`/api/cats/${cat.id}/photos`)
        .expect(200);
      expect(listed.body).toContainEqual(
        expect.objectContaining({
          id: uploaded.body.id,
          mediaType: "video",
          fullUrl: uploaded.body.fullUrl,
        }),
      );
    },
  );

  it("manages PDF document endpoints and records both audit events", async () => {
    const cat = await createCat(prisma, { name: unique("document") });

    const created = await authAgent
      .post(`/api/cats/${cat.id}/documents`)
      .attach("document", Buffer.from("%PDF-1.7\ncat document"), {
        filename: "medical record.pdf",
        contentType: "application/pdf",
      })
      .expect(201);

    expect(created.body).toMatchObject({
      catId: cat.id,
      fileName: "medical record.pdf",
    });
    expect(created.body.url).toContain(`cats/${cat.id}/documents/`);

    const documents = await authAgent
      .get(`/api/cats/${cat.id}/documents`)
      .expect(200);
    expect(documents.body).toHaveLength(1);
    expect(documents.body[0].id).toBe(created.body.id);

    await authAgent
      .delete(`/api/cats/${cat.id}/documents/${created.body.id}`)
      .expect(204);
    expect(
      (await authAgent.get(`/api/cats/${cat.id}/documents`).expect(200)).body,
    ).toEqual([]);

    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "document_created",
          oldValue: null,
          newValue: null,
          fileId: created.body.id,
          fileUrl: expect.any(String),
        }),
        expect.objectContaining({
          eventType: "document_deleted",
          oldValue: null,
          newValue: null,
          fileId: created.body.id,
          fileUrl: expect.any(String),
        }),
      ]),
    );
  });

  it("accepts image files as documents and stores a compressed full JPEG", async () => {
    const cat = await createCat(prisma, { name: unique("image-document") });
    const png = await sharp({
      create: {
        width: 8,
        height: 8,
        channels: 3,
        background: { r: 90, g: 40, b: 20 },
      },
    })
      .png()
      .toBuffer();
    const created = await authAgent
      .post(`/api/cats/${cat.id}/documents`)
      .attach("document", png, {
        filename: "scan.png",
        contentType: "image/png",
      })
      .expect(201);
    expect(created.body.fileName).toBe("scan.jpg");
    expect(created.body.url).toContain(`cats/${cat.id}/documents/`);
  });

  it("GET /api/cats lists active cat cards with filters", async () => {
    const location = await createLocation(prisma, "list");
    const prefix = unique("list");
    await createCat(prisma, {
      name: `${prefix} Mila`,
      currentLocationId: location.id,
      microchipNumber: `${prefix}-chip`,
    });

    const response = await authAgent
      .get("/api/cats")
      .query({ locationId: location.id, search: prefix, limit: 50 })
      .expect(200);

    expect(response.body.total).toBe(1);
    expect(response.body.data[0].name).toContain("Mila");
  });

  it("GET /api/cats/flight-candidates includes the readiness checklist", async () => {
    const cat = await createCat(prisma, {
      name: unique("flight-candidate"),
      microchipNumber: unique("flight-chip"),
      passport: true,
    });
    await prisma.cat.update({
      where: { id: cat.id },
      data: {
        adopterName: "Jordan Adopter",
        adopterAddress: "45 Travel Road",
        felvFivTestDone: true,
      },
    });
    await authAgent.put(`/api/cats/${cat.id}/flight-candidate`).expect(200);
    const linkedFlight = await prisma.flight.create({
      data: {
        date: new Date("2026-06-01"),
        airport: "Larnaca",
        flightNumber: unique("candidate-flight"),
        flightParent: "Travel Parent",
      },
    });
    await prisma.flightCatAssignment.create({
      data: {
        flightId: linkedFlight.id,
        catId: cat.id,
        f2fDone: true,
        tracesDone: false,
      },
    });
    await authAgent
      .post(`/api/cats/${cat.id}/vaccinations`)
      .send({ date: "2026-01-01", type: "CORE", vaccineName: "Core 1" })
      .expect(201);
    await authAgent
      .post(`/api/cats/${cat.id}/vaccinations`)
      .send({ date: "2026-02-01", type: "CORE", vaccineName: "Core 2" })
      .expect(201);
    await authAgent
      .post(`/api/cats/${cat.id}/vaccinations`)
      .send({
        date: "2026-03-01",
        type: "RABIES",
        validFrom: "2026-03-22",
        vaccineName: "Rabies",
      })
      .expect(201);

    const vaccinations = await authAgent
      .get(`/api/cats/${cat.id}/vaccinations`)
      .expect(200);
    expect(
      vaccinations.body.map(
        (vaccination: { type: string }) => vaccination.type,
      ),
    ).toEqual(expect.arrayContaining(["CORE", "RABIES"]));

    const response = await authAgent
      .get("/api/cats/flight-candidates")
      .expect(200);
    const candidate = response.body.find(
      (item: { id: string }) => item.id === cat.id,
    );

    expect(candidate).toMatchObject({
      id: cat.id,
      primaryPhotoUrl: null,
      flights: [
        {
          id: linkedFlight.id,
          flightNumber: linkedFlight.flightNumber,
          f2fDone: true,
          tracesDone: false,
        },
      ],
      adopterName: "Jordan Adopter",
      adopterAddress: "45 Travel Road",
      requirements: {
        firstVaccine: true,
        secondVaccine: true,
        rabies: true,
        passport: true,
        chipped: true,
        adopter: true,
        felvFivTestDone: true,
      },
    });
  });

  it("marks and unmarks flight candidates with audit events", async () => {
    const cat = await createCat(prisma, { name: unique("candidate-toggle") });
    await authAgent
      .put(`/api/cats/${cat.id}/flight-candidate`)
      .expect(200)
      .expect({ id: cat.id });
    await authAgent
      .delete(`/api/cats/${cat.id}/flight-candidate`)
      .expect(200)
      .expect({ id: cat.id });
    await expect(
      prisma.auditEvent.findMany({
        where: { catId: cat.id, eventType: "flight_candidate_changed" },
        orderBy: { occurredAt: "asc" },
      }),
    ).resolves.toMatchObject([
      { oldValue: "false", newValue: "true", actorUserId: authUser.id },
      { oldValue: "true", newValue: "false", actorUserId: authUser.id },
    ]);
  });

  it("supports vaccination and parasite-treatment CRUD with separate data fields", async () => {
    const cat = await createCat(prisma, { name: unique("preventive-crud") });
    const vaccination = await authAgent
      .post(`/api/cats/${cat.id}/vaccinations`)
      .send({ type: "CORE", date: "2026-01-01", vaccineName: "Vaccine A" })
      .expect(201);
    expect(vaccination.body).toHaveProperty("id");
    await expect(
      prisma.vaccination.findUniqueOrThrow({
        where: { id: vaccination.body.id },
      }),
    ).resolves.toMatchObject({
      createdByUserId: authUser.id,
      updatedByUserId: authUser.id,
    });
    await authAgent
      .patch(`/api/cats/vaccinations/${vaccination.body.id}`)
      .send({
        nextDueDate: "2027-01-01",
        reminderDueAt: "2026-12-28T09:30:12.123Z",
        vaccineName: "Vaccine B",
      })
      .expect(200);
    const reminder = await prisma.catTask.findFirstOrThrow({
      where: { vaccinationId: vaccination.body.id, deletedAt: null },
      include: { receivers: true },
    });
    expect(reminder.dueDate).toEqual(new Date("2026-12-28T09:30:12.123Z"));
    expect(reminder.receivers.map(({ userId }) => userId)).toEqual([
      authUser.id,
    ]);
    await expect(
      prisma.vaccination.findUniqueOrThrow({
        where: { id: vaccination.body.id },
      }),
    ).resolves.toMatchObject({
      createdByUserId: authUser.id,
      updatedByUserId: authUser.id,
    });
    const vaccinationList = await authAgent
      .get(`/api/cats/${cat.id}/vaccinations`)
      .expect(200);
    expect(vaccinationList.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "CORE",
          date: "2026-01-01",
          nextDueDate: "2027-01-01",
          vaccineName: "Vaccine B",
        }),
      ]),
    );
    await authAgent
      .delete(`/api/cats/vaccinations/${vaccination.body.id}`)
      .expect(204);
    expect(
      (await prisma.catTask.findUniqueOrThrow({ where: { id: reminder.id } }))
        .deletedAt,
    ).not.toBeNull();

    const parasiteTreatment = await authAgent
      .post(`/api/cats/${cat.id}/parasite-treatments`)
      .send({ type: "FLEAS_TICKS", date: "2026-02-01", productName: "Spot-on" })
      .expect(201);
    expect(parasiteTreatment.body).toHaveProperty("id");
    await expect(
      prisma.parasiteTreatment.findUniqueOrThrow({
        where: { id: parasiteTreatment.body.id },
      }),
    ).resolves.toMatchObject({
      createdByUserId: authUser.id,
      updatedByUserId: authUser.id,
    });
    await authAgent
      .patch(`/api/cats/parasite-treatments/${parasiteTreatment.body.id}`)
      .send({
        type: "COMBINED",
        nextDueDate: "2026-05-01",
        productName: "Combo",
      })
      .expect(200);
    await expect(
      prisma.parasiteTreatment.findUniqueOrThrow({
        where: { id: parasiteTreatment.body.id },
      }),
    ).resolves.toMatchObject({
      createdByUserId: authUser.id,
      updatedByUserId: authUser.id,
    });
    const parasiteList = await authAgent
      .get(`/api/cats/${cat.id}/parasite-treatments`)
      .expect(200);
    expect(parasiteList.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "COMBINED",
          date: "2026-02-01",
          nextDueDate: "2026-05-01",
          productName: "Combo",
        }),
      ]),
    );
    await authAgent
      .delete(`/api/cats/parasite-treatments/${parasiteTreatment.body.id}`)
      .expect(204);
  });

  it("creates a vaccination with the type as its name when vaccineName is omitted", async () => {
    const cat = await createCat(prisma, {
      name: unique("unnamed-vaccination"),
    });
    const vaccination = await authAgent
      .post(`/api/cats/${cat.id}/vaccinations`)
      .send({ type: "CORE", date: "2026-01-01" })
      .expect(201);

    await expect(
      prisma.vaccination.findUniqueOrThrow({
        where: { id: vaccination.body.id },
      }),
    ).resolves.toMatchObject({ type: "CORE", vaccineName: "Core" });
  });

  it("GET /api/cats/:id/card returns one cat card", async () => {
    const cat = await createCat(prisma, { name: unique("card") });

    const response = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);

    expect(response.body.id).toBe(cat.id);
    expect(response.body.primaryPhotoUrl).toBeNull();
    expect(response.body.felvFivTestDone).toBe(false);
  });

  it("GET /api/cats/favorites/active-treatments returns this user's favorite cats with active treatments", async () => {
    const cat = await createCat(prisma, { name: unique("favorite-active") });
    await authAgent.post(`/api/cats/${cat.id}/favorite`).expect(201);
    const today = new Date().toISOString().slice(0, 10);
    await authAgent
      .post(`/api/cats/${cat.id}/treatments`)
      .send({ shortName: "Current", startDate: today, dosesPerDay: 1 })
      .expect(201);

    const card = await authAgent.get(`/api/cats/${cat.id}/card`).expect(200);
    expect(card.body.isFavorite).toBe(true);
    const response = await authAgent
      .get("/api/cats/favorites/active-treatments")
      .expect(200);
    expect(response.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: cat.id,
          name: cat.name,
          nameNumber: cat.nameNumber,
          updatedAt: expect.any(String),
        }),
      ]),
    );
  });

  it("PATCH /api/cats/:id updates a cat card", async () => {
    const cat = await createCat(prisma, { name: unique("patch") });

    const response = await authAgent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: "Updated cat", felvFivTestDone: true, traces: true })
      .expect(200);

    expect(response.body.name).toBe("Updated cat");
    expect(response.body.felvFivTestDone).toBe(true);
    expect(response.body.traces).toBe(true);

    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "name_changed",
          oldValue: cat.name,
          newValue: "Updated cat",
        }),
        expect.objectContaining({
          eventType: "felv_fiv_test_done_changed",
          oldValue: "false",
          newValue: "true",
        }),
        expect.objectContaining({
          eventType: "traces_changed",
          oldValue: "false",
          newValue: "true",
        }),
      ]),
    );
    expect(history.body.data[0].actorId).toBe(authUser.id);
    expect(history.body.data[0].actorFullName).toEqual(expect.any(String));
  });

  it("rejects invalid traces values and accepts false", async () => {
    const cat = await createCat(prisma, { name: unique("traces") });
    for (const traces of ["true", null]) {
      await authAgent.patch(`/api/cats/${cat.id}`).send({ traces }).expect(400);
    }
    const response = await authAgent
      .patch(`/api/cats/${cat.id}`)
      .send({ traces: false })
      .expect(200);
    expect(response.body.traces).toBe(false);
  });

  it("PATCH /api/cats/:id rejects a non-boolean FeLV/FIV test status", async () => {
    const cat = await createCat(prisma, { name: unique("invalid-felv-fiv") });

    await authAgent
      .patch(`/api/cats/${cat.id}`)
      .send({ felvFivTestDone: "true" })
      .expect(400);
  });

  it("preserves creator attribution when another user updates a cat", async () => {
    const location = await createLocation(prisma, "creator");
    const created = await authAgent
      .post("/api/cats")
      .send({
        name: unique("creator-cat"),
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        currentLocationId: location.id,
      })
      .expect(201);
    const otherAuth = await createAuthenticatedAgent(app, prisma);

    await otherAuth.agent
      .patch(`/api/cats/${created.body.id}`)
      .send({ name: "Updated by second user" })
      .expect(200);

    const stored = await (prisma as any).cat.findUnique({
      where: { id: created.body.id },
    });
    expect(stored.createdByUserId).toBe(authUser.id);
  });

  it("returns newest-first multi-user history and suppresses no-op history", async () => {
    const cat = await createCat(prisma, { name: unique("history-order") });
    const otherAuth = await createAuthenticatedAgent(app, prisma);
    const firstName = unique("First history name");
    const secondName = unique("Second history name");

    await authAgent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: firstName })
      .expect(200);
    await otherAuth.agent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: secondName })
      .expect(200);
    await otherAuth.agent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: secondName })
      .expect(200);

    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.total).toBe(2);
    expect(history.body.data.map((event: any) => event.newValue)).toEqual([
      secondName,
      firstName,
    ]);
    expect(history.body.data[0].actorId).toBe(otherAuth.user.id);
  });

  it("lists all cat audit history and filters by user, cat, and date", async () => {
    const cat = await createCat(prisma, { name: unique("audit-all") });
    const otherAuth = await createAuthenticatedAgent(app, prisma);

    await authAgent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: "All history name" })
      .expect(200);
    await otherAuth.agent
      .patch(`/api/cats/${cat.id}`)
      .send({ name: "Updated by other user" })
      .expect(200);

    const all = await authAgent
      .get("/api/cats/history")
      .query({ limit: 50 })
      .expect(200);
    expect(all.body.total).toBeGreaterThanOrEqual(2);
    const latestCatEvent = all.body.data.find(
      (event: {
        catId: string | null;
        catName: string | null;
        actorId: string;
      }) => event.catId === cat.id,
    );
    expect(latestCatEvent).toMatchObject({
      catId: cat.id,
      actorId: otherAuth.user.id,
    });
    expect(latestCatEvent.catName).toBe("Updated by other user");
    expect(
      all.body.data.some((event: any) => event.eventType === "name_changed"),
    ).toBe(true);

    const byCat = await authAgent
      .get("/api/cats/history")
      .query({ catId: cat.id, limit: 50 })
      .expect(200);
    expect(byCat.body.data.length).toBeGreaterThanOrEqual(2);
    expect(byCat.body.data.every((event: any) => event.catId === cat.id)).toBe(
      true,
    );

    const byUser = await authAgent
      .get("/api/cats/history")
      .query({ userId: otherAuth.user.id, limit: 50 })
      .expect(200);
    expect(byUser.body.data.length).toBeGreaterThanOrEqual(1);
    expect(
      byUser.body.data.every(
        (event: any) => event.actorId === otherAuth.user.id,
      ),
    ).toBe(true);

    const today = new Date().toISOString().slice(0, 10);
    const byDate = await authAgent
      .get("/api/cats/history")
      .query({ from: today, to: today, limit: 50 })
      .expect(200);
    expect(byDate.body.total).toBeGreaterThanOrEqual(2);
  });

  it("returns photo history links while excluding deleted photos from active gallery", async () => {
    const cat = await createCat(prisma, { name: unique("photo-history") });

    const created = await authAgent
      .post(`/api/cats/${cat.id}/photos`)
      .attach("photo", Buffer.from("history image bytes"), {
        filename: "history.jpg",
        contentType: "image/jpeg",
      })
      .expect(201);
    await authAgent
      .delete(`/api/cats/${cat.id}/photos/${created.body.id}`)
      .expect(200);

    const photos = await authAgent
      .get(`/api/cats/${cat.id}/photos`)
      .expect(200);
    expect(photos.body).toHaveLength(0);
    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data.map((event: any) => event.eventType)).toEqual([
      "photo_deleted",
      "photo_created",
    ]);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "photo_created",
          fileId: created.body.id,
          fileUrl: expect.stringContaining("history.jpg"),
        }),
        expect.objectContaining({
          eventType: "photo_deleted",
          fileId: created.body.id,
          fileUrl: expect.stringContaining("history.jpg"),
        }),
      ]),
    );
  });

  it("manages cat weight history endpoints", async () => {
    const cat = await createCat(prisma, { name: unique("weight") });

    const created = await authAgent
      .post(`/api/cats/${cat.id}/weights`)
      .send({ weightKg: 3.8, measuredAt: "2026-07-30" })
      .expect(201);

    expect(created.body.weightKg).toBe(3.8);
    expect(created.body.measuredAt).toContain("2026-07-30");

    const list = await authAgent.get(`/api/cats/${cat.id}/weights`).expect(200);

    expect(list.body).toHaveLength(1);
    expect(list.body[0].id).toBe(created.body.id);

    await authAgent
      .delete(`/api/cats/${cat.id}/weights/${created.body.id}`)
      .expect(204);
    await expect(
      prisma.catWeight.findUniqueOrThrow({ where: { id: created.body.id } }),
    ).resolves.toMatchObject({ deletedAt: expect.any(Date), version: 1 });
    const weightsAfterDelete = await authAgent
      .get(`/api/cats/${cat.id}/weights`)
      .expect(200);
    expect(weightsAfterDelete.body).toEqual([]);

    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "weight_created",
          weightId: created.body.id,
          measuredAt: expect.stringContaining("2026-07-30"),
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
        expect.objectContaining({
          eventType: "weight_deleted",
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
      ]),
    );

    await authAgent
      .delete(`/api/cats/${cat.id}/weights/${created.body.id}`)
      .expect(404);
  });

  it("manages cat tags and filters cat cards by tag", async () => {
    const cat = await createCat(prisma, { name: unique("tagged") });
    await createCat(prisma, { name: unique("untagged") });

    const createdTag = await authAgent
      .post("/api/cats/tags")
      .send({ name: unique("tag"), color: "#8ecaff" })
      .expect(201);

    expect(createdTag.body.color).toBe("#8ecaff");

    const renamedTag = await authAgent
      .patch(`/api/cats/tags/${createdTag.body.id}`)
      .send({ color: "#ffd166" })
      .expect(200);

    expect(renamedTag.body.color).toBe("#ffd166");

    const taggedCat = await authAgent
      .post(`/api/cats/${cat.id}/tags/${createdTag.body.id}`)
      .expect(201);

    expect(taggedCat.body.tags).toEqual([
      { id: createdTag.body.id, name: createdTag.body.name, color: "#ffd166" },
    ]);

    const audit = await authAgent
      .get("/api/cats/history")
      .query({ userId: authUser.id, limit: 50 })
      .expect(200);
    expect(audit.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "tag_added_to_cat",
          catId: cat.id,
          tagId: createdTag.body.id,
          tagName: createdTag.body.name,
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
        expect.objectContaining({
          eventType: "tag_create",
          tagId: createdTag.body.id,
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
        expect.objectContaining({
          eventType: "tag_color_changed",
          tagId: createdTag.body.id,
          actorId: authUser.id,
          oldValue: "#8ecaff",
          newValue: "#ffd166",
        }),
      ]),
    );
    expect(
      audit.body.data.filter((event: { eventType: string }) =>
        event.eventType.startsWith("tag_"),
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "tag_create",
          tagId: createdTag.body.id,
          tagName: createdTag.body.name,
        }),
      ]),
    );
    expect(
      audit.body.data.some((event: { eventType: string }) =>
        ["tag_null", "location_null"].includes(event.eventType),
      ),
    ).toBe(false);
    const tagAuditEvents = await (prisma as any).auditEvent.findMany({
      where: { tagId: createdTag.body.id },
      orderBy: { createdAt: "asc" },
    });
    expect(tagAuditEvents.map((event: any) => event.action)).toContain(
      "create",
    );
    expect(tagAuditEvents.map((event: any) => event.action)).toContain(
      "color_changed",
    );
    expect(
      tagAuditEvents.every((event: any) => event.actorUserId === authUser.id),
    ).toBe(true);

    const list = await authAgent
      .get("/api/cats")
      .query({ tagId: createdTag.body.id })
      .expect(200);

    expect(list.body.data.map((item: { id: string }) => item.id)).toEqual([
      cat.id,
    ]);

    await authAgent.delete(`/api/cats/tags/${createdTag.body.id}`).expect(204);

    const catAfterTagDeletion = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);
    expect(catAfterTagDeletion.body.tags).toEqual([]);
    await expect(
      prisma.catTagOnCat.findUniqueOrThrow({
        where: { catId_tagId: { catId: cat.id, tagId: createdTag.body.id } },
      }),
    ).resolves.toMatchObject({ deletedAt: null });

    const catHistory = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(catHistory.body.data).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "tag_removed_from_cat",
          tag: expect.objectContaining({ id: createdTag.body.id }),
        }),
      ]),
    );

    const auditAfterDeletion = await authAgent
      .get("/api/cats/history")
      .query({ userId: authUser.id, limit: 50 })
      .expect(200);
    expect(auditAfterDeletion.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "tag_delete",
          tagId: createdTag.body.id,
          actorId: authUser.id,
        }),
      ]),
    );

    const restoredTag = await authAgent
      .post("/api/cats/tags")
      .send({ name: createdTag.body.name })
      .expect(201);
    expect(restoredTag.body.id).toBe(createdTag.body.id);
    const restoredCard = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);
    expect(restoredCard.body.tags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: createdTag.body.id }),
      ]),
    );
    const restoreAudit = await (prisma as any).auditEvent.findFirstOrThrow({
      where: { tagId: createdTag.body.id, action: "restore" },
    });
    expect(restoreAudit).toMatchObject({
      actorUserId: authUser.id,
      oldValue: null,
      newValue: null,
    });
  });

  it("partitions active tag names, lists tags, and assignments by test group", async () => {
    const testAuth = await createAuthenticatedAgent(app, prisma, true);
    const name = unique("tag");
    const regularTag = await authAgent
      .post("/api/cats/tags")
      .send({ name })
      .expect(201);
    const testTag = await testAuth.agent
      .post("/api/cats/tags")
      .send({ name })
      .expect(201);

    expect(testTag.body.id).not.toBe(regularTag.body.id);
    const reusedRegularTag = await authAgent
      .post("/api/cats/tags")
      .send({ name })
      .expect(201);
    const reusedTestTag = await testAuth.agent
      .post("/api/cats/tags")
      .send({ name })
      .expect(201);
    expect(reusedRegularTag.body.id).toBe(regularTag.body.id);
    expect(reusedTestTag.body.id).toBe(testTag.body.id);

    const regularTags = await authAgent.get("/api/cats/tags").expect(200);
    const testTags = await testAuth.agent.get("/api/cats/tags").expect(200);
    expect(regularTags.body.map((tag: { id: string }) => tag.id)).toContain(
      regularTag.body.id,
    );
    expect(regularTags.body.map((tag: { id: string }) => tag.id)).not.toContain(
      testTag.body.id,
    );
    expect(testTags.body.map((tag: { id: string }) => tag.id)).toContain(
      testTag.body.id,
    );
    expect(testTags.body.map((tag: { id: string }) => tag.id)).not.toContain(
      regularTag.body.id,
    );

    const testCat = await prisma.cat.create({
      data: {
        currentLocation: { create: { name: "Fixture location", isTest: true } },
        name: unique("test-tag-cat"),
        isTest: true,
      },
    });
    await testAuth.agent
      .post(`/api/cats/${testCat.id}/tags/${regularTag.body.id}`)
      .expect(404);
    const assigned = await testAuth.agent
      .post(`/api/cats/${testCat.id}/tags/${testTag.body.id}`)
      .expect(201);
    expect(assigned.body.tags).toContainEqual(
      expect.objectContaining({ id: testTag.body.id }),
    );

    await expect(
      prisma.auditEvent.findFirstOrThrow({
        where: { catId: testCat.id, tagId: testTag.body.id },
      }),
    ).resolves.toMatchObject({
      eventType: "tag_added_to_cat",
      tagId: testTag.body.id,
    });
  });

  it("creates, reads, and replaces multiple location owners", async () => {
    await authAgent
      .post("/api/locations")
      .send({ name: unique("invalid-favorite"), isFavorite: true })
      .expect(400);
    const other = await prisma.user.create({
      data: {
        email: `${unique("location-owner")}@example.com`,
        fullName: "Other Owner",
        isTest: authUser.isTest,
      },
    });
    const created = await authAgent
      .post("/api/locations")
      .send({
        name: unique("multiple-owners"),
        ownerIds: [authUser.id, other.id],
      })
      .expect(201);
    const read = await authAgent
      .get(`/api/locations/${created.body.id}`)
      .expect(200);
    expect(read.body.isFavorite).toBe(false);
    await authAgent
      .patch(`/api/locations/${created.body.id}`)
      .send({ isFavorite: "true" })
      .expect(400);
    expect(
      read.body.owners.map((owner: { id: string }) => owner.id).sort(),
    ).toEqual([authUser.id, other.id].sort());
    await authAgent
      .patch(`/api/locations/${created.body.id}`)
      .send({ ownerIds: [other.id] })
      .expect(200);
    const updated = await authAgent
      .get(`/api/locations/${created.body.id}`)
      .expect(200);
    expect(
      updated.body.owners.map((owner: { id: string }) => owner.id),
    ).toEqual([other.id]);
    await authAgent
      .patch(`/api/locations/${created.body.id}`)
      .send({ ownerIds: [] })
      .expect(200);
    const cleared = await authAgent
      .get(`/api/locations/${created.body.id}`)
      .expect(200);
    expect(cleared.body.owners).toEqual([]);
  });

  it("audits location mutations and soft deletes locations", async () => {
    const created = await authAgent
      .post("/api/locations")
      .send({ name: unique("audited-location") })
      .expect(201);

    await authAgent
      .patch(`/api/locations/${created.body.id}`)
      .send({ name: "After", ownerIds: [authUser.id], isFavorite: true })
      .expect(200);
    await authAgent
      .get(`/api/locations/${created.body.id}`)
      .expect(200)
      .expect((response) => {
        expect(response.body.isFavorite).toBe(true);
      });

    await authAgent.delete(`/api/locations/${created.body.id}`).expect(204);
    await authAgent.get(`/api/locations/${created.body.id}`).expect(404);

    const locations = await authAgent.get("/api/locations").expect(200);
    expect(
      locations.body.data.map((location: { id: string }) => location.id),
    ).not.toContain(created.body.id);

    const audit = await authAgent
      .get("/api/cats/history")
      .query({ userId: authUser.id, limit: 100 })
      .expect(200);
    expect(audit.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "location_create",
          locationId: created.body.id,
          actorId: authUser.id,
        }),
        expect.objectContaining({
          eventType: "location_name_changed",
          locationId: created.body.id,
          actorId: authUser.id,
        }),
        expect.objectContaining({
          eventType: "location_owner_changed",
          locationId: created.body.id,
          locationName: expect.any(String),
        }),
        expect.objectContaining({
          eventType: "location_favorite_changed",
          locationId: created.body.id,
          oldValue: "No",
          newValue: "Yes",
        }),
        expect.objectContaining({
          eventType: "location_delete",
          locationId: created.body.id,
          actorId: authUser.id,
        }),
      ]),
    );
  });

  it("does not delete locations assigned to cats", async () => {
    const location = await authAgent
      .post("/api/locations")
      .send({ name: unique("occupied-location") })
      .expect(201);
    await createCat(prisma, {
      name: unique("occupied-cat"),
      currentLocationId: location.body.id,
    });

    await authAgent.delete(`/api/locations/${location.body.id}`).expect(409);
    await authAgent.get(`/api/locations/${location.body.id}`).expect(200);
  });

  it("enforces active location name uniqueness within each test partition", async () => {
    const testAuth = await createAuthenticatedAgent(app, prisma, true);
    const name = unique("partitioned-location");
    const regularLocation = await authAgent
      .post("/api/locations")
      .send({ name })
      .expect(201);
    const testLocation = await testAuth.agent
      .post("/api/locations")
      .send({ name })
      .expect(201);
    const regularOnlyName = unique("regular-only-location");
    await authAgent
      .post("/api/locations")
      .send({ name: regularOnlyName })
      .expect(201);

    await authAgent.post("/api/locations").send({ name }).expect(409);
    const testTarget = await testAuth.agent
      .post("/api/locations")
      .send({ name: unique("test-target") })
      .expect(201);
    await testAuth.agent
      .patch(`/api/locations/${testTarget.body.id}`)
      .send({ name: regularOnlyName })
      .expect(200);

    expect(regularLocation.body.id).not.toBe(testLocation.body.id);
  });

  it("partitions active archiving reason names and lists by test group", async () => {
    const testAuth = await createAuthenticatedAgent(app, prisma, true);
    const name = unique("partitioned-reason");
    const regularReason = await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name })
      .expect(201);
    const testReason = await testAuth.agent
      .post("/api/cats/archiving-reasons")
      .send({ name })
      .expect(201);
    const regularOnlyName = unique("regular-only-reason");
    await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name: regularOnlyName })
      .expect(201);

    await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name })
      .expect(409);
    const testTarget = await testAuth.agent
      .post("/api/cats/archiving-reasons")
      .send({ name: unique("test-target-reason") })
      .expect(201);
    await testAuth.agent
      .patch(`/api/cats/archiving-reasons/${testTarget.body.id}`)
      .send({ name: regularOnlyName })
      .expect(200);

    const regularReasons = await authAgent
      .get("/api/cats/archiving-reasons")
      .expect(200);
    const testReasons = await testAuth.agent
      .get("/api/cats/archiving-reasons")
      .expect(200);
    expect(
      regularReasons.body.map((reason: { id: string }) => reason.id),
    ).toContain(regularReason.body.id);
    expect(
      regularReasons.body.map((reason: { id: string }) => reason.id),
    ).not.toContain(testReason.body.id);
    expect(
      testReasons.body.map((reason: { id: string }) => reason.id),
    ).toContain(testReason.body.id);
    expect(
      testReasons.body.map((reason: { id: string }) => reason.id),
    ).not.toContain(regularReason.body.id);
  });

  it("archives cats with audited archiving reasons and filters archived cats", async () => {
    const cat = await createCat(prisma, { name: unique("archived-cat") });
    const reasonName = unique("adopted-cy");
    const createdReason = await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name: reasonName })
      .expect(201);
    expect(createdReason.body).toEqual({ id: expect.any(String) });
    const updatedReasonName = `${reasonName} updated`;
    const updatedReason = await authAgent
      .patch(`/api/cats/archiving-reasons/${createdReason.body.id}`)
      .send({ name: updatedReasonName })
      .expect(200);
    expect(updatedReason.body).toEqual({ id: createdReason.body.id });

    const archivingDate = "2024-06-15";
    const archived = await authAgent
      .post(`/api/cats/${cat.id}/archive`)
      .send({ reasonId: updatedReason.body.id, archivingDate })
      .expect(201);
    expect(archived.body).toEqual({ id: cat.id });

    const archivedCard = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);
    expect(archivedCard.body).toMatchObject({
      archivingReasonId: updatedReason.body.id,
      archivingReasonName: updatedReasonName,
      archivedAt: `${archivingDate}T00:00:00.000Z`,
    });

    const archivedSearch = await authAgent
      .get("/api/cats")
      .query({ archived: true })
      .expect(200);
    expect(
      archivedSearch.body.data.map((item: { id: string }) => item.id),
    ).toContain(cat.id);

    const reasonEvents = await prisma.auditEvent.findMany({
      where: { archivingReasonId: updatedReason.body.id },
      orderBy: { occurredAt: "asc" },
    });
    expect(reasonEvents.map((event) => event.eventType)).toEqual([
      "archiving_reason_create",
      "archiving_reason_update",
      "cat_archived",
    ]);
    const dearchived = await authAgent
      .post(`/api/cats/${cat.id}/dearchive`)
      .expect(201);
    expect(dearchived.body).toEqual({ id: cat.id });
    const restoredCard = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);
    expect(restoredCard.body).toMatchObject({
      archivedAt: null,
      archivingReasonId: null,
      archivingReasonName: null,
    });
    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "cat_archived",
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
        expect.objectContaining({
          eventType: "cat_dearchived",
          actorId: authUser.id,
          oldValue: null,
          newValue: null,
        }),
      ]),
    );
    await authAgent
      .delete(`/api/cats/archiving-reasons/${updatedReason.body.id}`)
      .expect(204);

    const unusedReason = await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name: unique("unused-reason") })
      .expect(201);
    await authAgent
      .delete(`/api/cats/archiving-reasons/${unusedReason.body.id}`)
      .expect(204);
    const reasons = await authAgent
      .get("/api/cats/archiving-reasons")
      .expect(200);
    expect(
      reasons.body.map((reason: { id: string }) => reason.id),
    ).not.toContain(unusedReason.body.id);

    const globalAudit = await authAgent
      .get("/api/cats/history")
      .query({ userId: authUser.id, limit: 100 })
      .expect(200);
    expect(globalAudit.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "archiving_reason_create",
          actorId: authUser.id,
        }),
        expect.objectContaining({
          eventType: "archiving_reason_update",
          actorId: authUser.id,
        }),
        expect.objectContaining({
          eventType: "archiving_reason_delete",
          actorId: authUser.id,
        }),
      ]),
    );
  });

  it("reassigns cats when deleting an assigned archiving reason", async () => {
    const source = await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name: unique("replace-source") })
      .expect(201);
    const replacement = await authAgent
      .post("/api/cats/archiving-reasons")
      .send({ name: unique("replace-target") })
      .expect(201);
    const cat = await createCat(prisma, { name: unique("replace-cat") });
    await prisma.cat.update({
      where: { id: cat.id },
      data: { archivingReasonId: source.body.id },
    });

    await authAgent
      .delete(`/api/cats/archiving-reasons/${source.body.id}`)
      .send({ replacementReasonId: replacement.body.id })
      .expect(204);

    const updatedCat = await authAgent
      .get(`/api/cats/${cat.id}/card`)
      .expect(200);
    expect(updatedCat.body.archivingReasonId).toBe(replacement.body.id);
    const reasons = await authAgent
      .get("/api/cats/archiving-reasons")
      .expect(200);
    expect(
      reasons.body.map((reason: { id: string }) => reason.id),
    ).not.toContain(source.body.id);
  });

  it("returns validation and not found errors", async () => {
    await authAgent.get("/api/cats").query({ limit: 101 }).expect(400);
    await authAgent.get("/api/cats/missing/card").expect(404);
    await authAgent.put("/api/cats/missing/primary-photo").expect(404);
    await authAgent
      .post("/api/cats")
      .send({
        name: "Invalid Photo Field Cat",
        sex: "UNKNOWN",
        sterilizationStatus: "UNKNOWN",
        primaryPhotoKey: "cats/not-allowed.jpg",
      })
      .expect(400);
  });

  it("manages cat tasks and records completion by a receiver", async () => {
    const cat = await createCat(prisma, { name: unique("task-cat") });
    const receiver = await createAuthenticatedAgent(app, prisma);
    const dueDate = new Date(Date.now() + 86_400_000).toISOString();
    const created = await authAgent
      .post(`/api/cats/${cat.id}/tasks`)
      .send({
        comment: "  Give medicine  ",
        dueDate,
        receiverIds: [receiver.user.id],
      })
      .expect(201);
    expect(created.body).toEqual({ id: expect.any(String) });

    const updated = await receiver.agent
      .patch(`/api/cats/tasks/${created.body.id}`)
      .send({ comment: "Give evening medicine" })
      .expect(200);
    expect(updated.body).toEqual({ id: created.body.id });
    const tasks = await authAgent.get(`/api/cats/${cat.id}/tasks`).expect(200);
    expect(tasks.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.body.id,
          comment: "Give evening medicine",
          receiverIds: [receiver.user.id],
          completedAt: null,
          completedBy: null,
        }),
      ]),
    );

    const completed = await receiver.agent
      .post(`/api/cats/tasks/${created.body.id}/complete`)
      .expect(201);
    expect(completed.body).toEqual({ id: created.body.id });
    const completedTasks = await authAgent
      .get(`/api/cats/${cat.id}/tasks`)
      .expect(200);
    expect(completedTasks.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: created.body.id,
          completedBy: expect.objectContaining({ id: receiver.user.id }),
          completedAt: expect.any(String),
        }),
      ]),
    );
    const beforeDelete = await prisma.catTask.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    await authAgent.delete(`/api/cats/tasks/${created.body.id}`).expect(204);
    const deleted = await prisma.catTask.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(deleted.deletedAt).toEqual(expect.any(Date));
    expect(deleted.concurrencyToken).not.toBe(beforeDelete.concurrencyToken);
    const tasksAfterDeletion = await authAgent
      .get(`/api/cats/${cat.id}/tasks`)
      .expect(200);
    expect(tasksAfterDeletion.body).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.body.id }),
      ]),
    );
    const history = await authAgent
      .get(`/api/cats/${cat.id}/history`)
      .expect(200);
    expect(history.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "task_created",
          taskId: created.body.id,
          taskComment: "Give evening medicine",
          actorId: authUser.id,
        }),
        expect.objectContaining({
          eventType: "task_comment_changed",
          actorId: receiver.user.id,
        }),
        expect.objectContaining({
          eventType: "task_completed",
          actorId: receiver.user.id,
        }),
        expect.objectContaining({
          eventType: "task_deleted",
          actorId: authUser.id,
        }),
      ]),
    );
  });

  it("creates receiver notifications only after the due date", async () => {
    const cat = await createCat(prisma, { name: unique("overdue-task-cat") });
    const dueDate = new Date("1000-01-01T00:00:00.000Z");
    const created = await authAgent
      .post(`/api/cats/${cat.id}/tasks`)
      .send({
        comment: "Check wound",
        dueDate: new Date(Date.now() + 86_400_000).toISOString(),
        receiverIds: [authUser.id],
      })
      .expect(201);
    await prisma.$transaction(async (transaction) => {
      await transaction.catTask.update({
        where: { id: created.body.id },
        data: { dueDate },
      });
      const notifications = new SendDueTaskNotificationsHandler(
        transaction as PrismaService,
        moduleRef.get(PushNotificationService),
      );
      await notifications.handle(new Date(dueDate.getTime() - 1));
      expect(
        await transaction.taskNotification.count({
          where: { taskId: created.body.id },
        }),
      ).toBe(0);
      await notifications.handle(dueDate);
      expect(
        await transaction.taskNotification.count({
          where: { taskId: created.body.id, userId: authUser.id },
        }),
      ).toBe(1);
    });
    const response = await authAgent
      .get("/api/notifications")
      .query({ skip: 0, limit: 10 })
      .expect(200);
    expect(response.body).toMatchObject({
      data: expect.arrayContaining([
        expect.objectContaining({
          taskId: created.body.id,
          catId: cat.id,
          comment: "Check wound",
        }),
      ]),
      skip: 0,
      limit: 10,
    });
  });

  it("allows an owner to dismiss their notification", async () => {
    const cat = await createCat(prisma, {
      name: unique("dismiss-notification-cat"),
    });
    const treatment = await prisma.catTreatment.create({
      data: {
        catId: cat.id,
        createdByUserId: authUser.id,
        shortName: "Dismiss me",
        startDate: new Date(),
        dosesPerDay: 1,
      },
    });
    const notification = await prisma.taskNotification.create({
      data: { treatmentId: treatment.id, userId: authUser.id },
    });

    await authAgent.delete(`/api/notifications/${notification.id}`).expect(204);
    expect(
      await prisma.taskNotification.findUniqueOrThrow({
        where: { id: notification.id },
      }),
    ).toMatchObject({
      deletedAt: expect.any(Date),
      version: 1,
    });
    await authAgent.delete(`/api/notifications/${notification.id}`).expect(404);
  });
});

function unique(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function createAuthenticatedAgent(
  app: INestApplication,
  prisma: PrismaClient,
  isTest = false,
  role: "OWNER" | "ADMIN" | "STAFF" | "VIEWER" = "OWNER",
) {
  const email = `${unique("cats-auth")}@example.com`;
  const password = "cats-integration-password";
  const passwordHash = await bcrypt.hash(password, 10);

  await prisma.user.create({
    data: {
      email,
      fullName: "Cats Integration User",
      role,
      status: "ACTIVE",
      passwordHash,
      isTest,
    },
  });

  const agent = request.agent(app.getHttpServer());
  const login = await agent
    .post("/auth/login")
    .send({ email, password })
    .expect(200);

  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return { agent, user: { id: user.id, email, isTest: user.isTest } };
}

async function createLocation(prisma: PrismaClient, prefix: string) {
  return (prisma as any).location.create({
    data: { name: unique(`endpoint-${prefix}`), status: "ACTIVE" },
  });
}

async function createCat(
  prisma: PrismaClient,
  data: {
    name: string;
    currentLocationId?: string;
    microchipNumber?: string;
    passport?: boolean;
  },
) {
  return prisma.cat.create({
    data: {
      currentLocation: data.currentLocationId
        ? { connect: { id: data.currentLocationId } }
        : { create: { name: unique("fixture-location") } },
      name: data.name,
      sex: "UNKNOWN",
      sterilizationStatus: "UNKNOWN",
      microchipNumber: data.microchipNumber ?? null,
      passport: data.passport ?? false,
    },
  });
}

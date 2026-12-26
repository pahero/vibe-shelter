import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import * as bcrypt from "bcrypt";
import request from "supertest";
import { AppModule } from "@/app.module";
import { setupApp } from "@/app.setup";
import { generateIntegrationTestConfig } from "@/test-utils/test-configuration";
import {
  getGarageTestConnection,
  getIntegrationTestDatabaseUrl,
  getIntegrationTestS3Bucket,
} from "@/test-utils/test-db-env";

describe("Organization and vet clinic endpoints", () => {
  let app: INestApplication;
  let moduleRef: TestingModule;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof request.agent>;
  let staff: ReturnType<typeof request.agent>;
  let actorId: string;

  beforeAll(async () => {
    const s3 = getGarageTestConnection();
    moduleRef = await Test.createTestingModule({
      imports: [
        AppModule,
        ConfigModule.forRoot({
          load: [
            generateIntegrationTestConfig(
              getIntegrationTestDatabaseUrl(),
              s3.endpoint,
              s3.accessKey,
              s3.secretAccessKey,
              getIntegrationTestS3Bucket(),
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
    const password = "integration-password";
    const hash = await bcrypt.hash(password, 10);
    const adminUser = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Admin",
        role: "ADMIN",
        passwordHash: hash,
      },
    });
    const staffUser = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Staff",
        role: "STAFF",
        passwordHash: hash,
      },
    });
    actorId = adminUser.id;
    admin = request.agent(app.getHttpServer());
    staff = request.agent(app.getHttpServer());
    await admin
      .post("/auth/login")
      .send({ email: adminUser.email, password })
      .expect(200);
    await staff
      .post("/auth/login")
      .send({ email: staffUser.email, password })
      .expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await moduleRef?.close();
  });

  it("optionally lists deleted records without crossing partitions", async () => {
    const user = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Responsible",
      },
    });
    const organization = await prisma.organization.create({
      data: {
        name: `Deleted ${crypto.randomUUID()}`,
        responsibleUserId: user.id,
        deletedAt: new Date(),
      },
    });
    const otherOrganization = await prisma.organization.create({
      data: {
        name: `Other ${crypto.randomUUID()}`,
        responsibleUserId: user.id,
        deletedAt: new Date(),
        isTest: true,
      },
    });
    const clinic = await prisma.vetClinic.create({
      data: { name: `Deleted ${crypto.randomUUID()}`, deletedAt: new Date() },
    });
    const otherClinic = await prisma.vetClinic.create({
      data: {
        name: `Other ${crypto.randomUUID()}`,
        deletedAt: new Date(),
        isTest: true,
      },
    });

    for (const [path, id, otherId] of [
      ["/api/organizations", organization.id, otherOrganization.id],
      ["/api/vet-clinics", clinic.id, otherClinic.id],
    ]) {
      for (const query of ["", "?includeDeleted=false"]) {
        const response = await staff.get(`${path}${query}`).expect(200);
        expect(response.body).not.toEqual(
          expect.arrayContaining([expect.objectContaining({ id })]),
        );
      }
      const response = await staff
        .get(`${path}?includeDeleted=true`)
        .expect(200);
      expect(response.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id, deletedAt: expect.any(String) }),
        ]),
      );
      expect(response.body).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: otherId })]),
      );
      await staff.get(`${path}?includeDeleted=invalid`).expect(400);
    }
  });

  it("supports organization CRUD, restoration, permissions, and user reassignment", async () => {
    const responsible = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Responsible",
      },
    });
    const replacement = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Replacement",
      },
    });
    const otherPartition = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Test",
        isTest: true,
      },
    });
    const name = `Organization ${crypto.randomUUID()}`;
    await request(app.getHttpServer()).get("/api/organizations").expect(401);
    await staff
      .post("/api/organizations")
      .send({ name, responsibleUserId: responsible.id })
      .expect(403);
    await admin
      .post("/api/organizations")
      .send({ name, responsibleUserId: otherPartition.id })
      .expect(400);
    const created = await admin
      .post("/api/organizations")
      .send({ name: ` ${name} `, responsibleUserId: responsible.id })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await staff
      .get(`/api/organizations/${id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ name, responsibleUserId: responsible.id }),
      );
    await staff
      .get("/api/organizations")
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual(
          expect.arrayContaining([expect.objectContaining({ id })]),
        ),
      );
    await admin.delete(`/admin/users/${responsible.id}`).expect(409);
    await admin
      .patch(`/admin/users/${responsible.id}`)
      .send({ isTest: true })
      .expect(409);
    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: responsible.id } }),
    ).resolves.toMatchObject({ isTest: false, deletedAt: null });
    await admin
      .patch(`/api/organizations/${id}`)
      .send({ name: `${name} updated`, responsibleUserId: replacement.id })
      .expect(200);
    await admin.delete(`/admin/users/${responsible.id}`).expect(204);
    await admin.delete(`/api/organizations/${id}`).expect(204);
    await staff.get(`/api/organizations/${id}`).expect(404);
    await admin.post(`/api/organizations/${id}/restore`).send({}).expect(200);
    await staff
      .get(`/api/organizations/${id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ responsibleUserId: replacement.id }),
      );
    const events = await prisma.auditEvent.findMany({
      where: { organizationId: id },
      orderBy: { createdAt: "asc" },
    });
    expect(events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        "organization_created",
        "organization_name_changed",
        "organization_responsible_user_changed",
        "organization_deleted",
        "organization_restored",
      ]),
    );
    await staff.get("/api/cats/history").expect(200);
    expect(
      events.filter((event) => event.eventType.endsWith("_created")),
    ).toMatchObject([{ actorUserId: actorId, oldValue: null, newValue: null }]);
  });

  it("supports vet clinic CRUD, restoration, authorization and optional fields", async () => {
    const name = `Clinic ${crypto.randomUUID()}`;
    await request(app.getHttpServer()).get("/api/vet-clinics").expect(401);
    await staff.post("/api/vet-clinics").send({ name }).expect(403);
    await admin
      .post("/api/vet-clinics")
      .send({ name, email: "invalid" })
      .expect(400);
    const created = await admin
      .post("/api/vet-clinics")
      .send({
        name: ` ${name} `,
        email: "vet@example.com",
        phone: " 123 ",
        address: " Street ",
      })
      .expect(201);
    const id = (created.body as { id: string }).id;
    await staff
      .get(`/api/vet-clinics/${id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          name,
          email: "vet@example.com",
          phone: "123",
          address: "Street",
        }),
      );
    await staff
      .get("/api/vet-clinics")
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual(
          expect.arrayContaining([expect.objectContaining({ id })]),
        ),
      );
    await admin
      .patch(`/api/vet-clinics/${id}`)
      .send({ name: `${name} updated`, email: null, phone: "", address: "New" })
      .expect(200);
    await admin.delete(`/api/vet-clinics/${id}`).expect(204);
    await staff.get(`/api/vet-clinics/${id}`).expect(404);
    await admin.post(`/api/vet-clinics/${id}/restore`).expect(200);
    await staff
      .get(`/api/vet-clinics/${id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          email: null,
          phone: null,
          address: "New",
        }),
      );
    const events = await prisma.auditEvent.findMany({
      where: { vetClinicId: id },
    });
    expect(events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        "vet_clinic_created",
        "vet_clinic_name_changed",
        "vet_clinic_email_changed",
        "vet_clinic_phone_changed",
        "vet_clinic_address_changed",
        "vet_clinic_deleted",
        "vet_clinic_restored",
      ]),
    );
  });

  it("allows a deleted organization to be restored with a replacement user", async () => {
    const former = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Former responsible user",
      },
    });
    const replacement = await prisma.user.create({
      data: {
        email: `${crypto.randomUUID()}@example.com`,
        fullName: "Replacement responsible user",
      },
    });
    const organization = await prisma.organization.create({
      data: { name: "Deleted organization", responsibleUserId: former.id },
    });
    await admin.delete(`/api/organizations/${organization.id}`).expect(204);
    await admin.delete(`/admin/users/${former.id}`).expect(204);
    await admin
      .post(`/api/organizations/${organization.id}/restore`)
      .send({})
      .expect(400);
    await admin
      .post(`/api/organizations/${organization.id}/restore`)
      .send({ responsibleUserId: replacement.id })
      .expect(200);
    await staff
      .get(`/api/organizations/${organization.id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ responsibleUserId: replacement.id }),
      );
  });
});

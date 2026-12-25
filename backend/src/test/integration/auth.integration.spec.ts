import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import * as bcrypt from "bcrypt";
import { AppModule } from "@/app.module";
import { setupApp } from "@/app.setup";
import { generateIntegrationTestConfig } from "@/test-utils/test-configuration";
import {
  getGarageTestConnection,
  getIntegrationTestDatabaseUrl,
  getIntegrationTestS3Bucket,
} from "@/test-utils/test-db-env";

describe("Authentication endpoints", () => {
  let app: INestApplication;
  let moduleRef: TestingModule;
  let prisma: PrismaClient;

  beforeAll(async () => {
    const databaseUrl = getIntegrationTestDatabaseUrl();
    const bucket = getIntegrationTestS3Bucket();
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
              bucket,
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
  });

  afterAll(async () => {
    await app?.close();
    await moduleRef?.close();
  });

  it("allows viewers to read and change their password but denies mutations", async () => {
    const email = `${unique()}@example.com`;
    const password = "InitialPassword123!";
    await prisma.user.create({
      data: {
        email,
        role: "VIEWER",
        fullName: "Viewer",
        status: "ACTIVE",
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post("/auth/login").send({ email, password }).expect(200);
    await agent
      .get("/auth/me")
      .expect(200)
      .expect(({ body }) => {
        expect(body.role).toBe("viewer");
      });
    await agent.get("/api/cats").expect(200);
    await agent.patch("/auth/me").send({ fullName: "Changed" }).expect(403);
    await agent.post("/api/cats").send({}).expect(403);
    await agent.patch("/api/cats/example").send({}).expect(403);
    await agent.put("/api/cats/example/flight-candidate").send({}).expect(403);
    await agent.delete("/api/cats/example/flight-candidate").expect(403);
    await agent.post("/api/flights").send({}).expect(403);
    await agent.post("/api/cats/example/medical-notes").send({}).expect(403);
    await agent.post("/api/cats/example/treatments").send({}).expect(403);
    await agent.post("/api/cats/example/tasks").send({}).expect(403);
    await agent.post("/api/cats/example/vaccinations").send({}).expect(403);
    await agent
      .post("/api/cats/example/parasite-treatments")
      .send({})
      .expect(403);
    await agent.delete("/api/notifications/example").expect(404);
    await agent.post("/api/locations").send({}).expect(403);
    await agent.post("/api/cats/archiving-reasons").send({}).expect(403);
    await agent.post("/admin/users").send({}).expect(403);
    await agent
      .post("/auth/change-password")
      .send({
        currentPassword: password,
        newPassword: "ReplacementPassword123!",
        newPasswordConfirmation: "ReplacementPassword123!",
      })
      .expect(201);
    await agent.post("/auth/token").expect(200);
    await agent.post("/auth/logout").expect(200);
  });

  it("allows a viewer to replace a temporary password", async () => {
    const email = `${unique()}@example.com`;
    const password = "TemporaryPassword123!";
    await prisma.user.create({
      data: {
        email,
        fullName: "Viewer",
        role: "VIEWER",
        status: "ACTIVE",
        passwordChangeRequired: true,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post("/auth/login").send({ email, password }).expect(200);
    await agent.post("/api/cats").send({}).expect(403);
    await agent
      .post("/auth/replace-temporary-password")
      .send({
        newPassword: "ReplacementPassword123!",
        newPasswordConfirmation: "ReplacementPassword123!",
      })
      .expect(201);
    await agent.get("/api/cats").expect(200);
  });

  it("logs in with a JWT, refreshes it, changes the password, and logs out", async () => {
    const email = `${unique()}@example.com`;
    const oldPassword = "InitialPassword123!";
    const user = await prisma.user.create({
      data: {
        email,
        fullName: "Auth Integration User",
        status: "ACTIVE",
        passwordHash: await bcrypt.hash(oldPassword, 10),
      },
    });
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post("/auth/login")
      .send({ email, password: oldPassword })
      .expect(200);
    expect(login.body).toMatchObject({
      id: user.id,
      email,
      passwordChangeRequired: false,
    });
    await agent
      .get("/auth/me")
      .expect(200)
      .expect(({ body }) => expect(body.id).toBe(user.id));
    await agent
      .post("/auth/token")
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({ message: "Tokens refreshed" }),
      );
    await agent.get("/auth/me").expect(200);
    await agent
      .patch("/auth/me")
      .send({ fullName: "Updated Auth User" })
      .expect(200)
      .expect(({ body }) => expect(body).toEqual({ id: user.id }));
    await agent.post("/auth/token").expect(200);
    await agent
      .get("/auth/me")
      .expect(200)
      .expect(({ body }) => expect(body.fullName).toBe("Updated Auth User"));
    await agent
      .post("/auth/change-password")
      .send({
        currentPassword: oldPassword,
        newPassword: "ReplacementPassword123!",
        newPasswordConfirmation: "ReplacementPassword123!",
      })
      .expect(201)
      .expect(({ body }) => expect(body).toEqual({ id: user.id }));
    await agent.post("/auth/logout").expect(200);
    await agent.get("/auth/me").expect(401);

    const newAgent = request.agent(app.getHttpServer());
    await newAgent
      .post("/auth/login")
      .send({ email, password: "ReplacementPassword123!" })
      .expect(200);
    await newAgent.get("/auth/me").expect(200);
  });

  it("replaces a temporary password before granting normal access", async () => {
    const email = `${unique()}@example.com`;
    const password = "TemporaryPassword123!";
    const user = await prisma.user.create({
      data: {
        fullName: "Test User",
        email,
        status: "ACTIVE",
        passwordHash: await bcrypt.hash(password, 10),
        passwordChangeRequired: true,
      },
    });
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post("/auth/login")
      .send({ email, password })
      .expect(200);
    expect(login.body.passwordChangeRequired).toBe(true);
    await agent
      .post("/auth/replace-temporary-password")
      .send({
        newPassword: "PermanentPassword123!",
        newPasswordConfirmation: "PermanentPassword123!",
      })
      .expect(201)
      .expect(({ body }) => expect(body).toEqual({ id: user.id }));
    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).resolves.toMatchObject({ passwordChangeRequired: false });
  });

  it("rejects invalid credentials and mismatched password confirmations", async () => {
    const email = `${unique()}@example.com`;
    const user = await prisma.user.create({
      data: {
        fullName: "Test User",
        email,
        status: "ACTIVE",
        passwordHash: await bcrypt.hash("Password123!", 10),
      },
    });
    const agent = request.agent(app.getHttpServer());
    await agent
      .post("/auth/login")
      .send({ email, password: "incorrect" })
      .expect(401);
    await agent
      .post("/auth/login")
      .send({ email, password: "Password123!" })
      .expect(200);
    await agent
      .post("/auth/change-password")
      .send({
        currentPassword: "Password123!",
        newPassword: "NewPassword123!",
        newPasswordConfirmation: "DifferentPassword123!",
      })
      .expect(400);
    await agent
      .post("/auth/replace-temporary-password")
      .send({
        newPassword: "NewPassword123!",
        newPasswordConfirmation: "DifferentPassword123!",
      })
      .expect(400);
    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).resolves.toMatchObject({ passwordChangeRequired: false });
  });

  it("starts Google OAuth with a redirect", async () => {
    const response = await request(app.getHttpServer())
      .get("/auth/google")
      .expect(302);
    expect(response.headers.location).toContain("accounts.google.com");
  });

  it("allows only owners to invoke the Better Stack test error endpoint", async () => {
    const email = `${unique()}@example.com`;
    const password = "OwnerPassword123!";
    await prisma.user.create({
      data: {
        email,
        fullName: "Owner Test User",
        status: "ACTIVE",
        role: "OWNER",
        passwordHash: await bcrypt.hash(password, 10),
      },
    });

    const ownerAgent = request.agent(app.getHttpServer());
    await ownerAgent.post("/auth/login").send({ email, password }).expect(200);
    await ownerAgent.get("/api/sentry-test-error").expect(500);
    await request(app.getHttpServer())
      .get("/api/sentry-test-error")
      .expect(401);
  });

  it("restricts invoice recognition to owners and validates uploads", async () => {
    const password = "OwnerPassword123!";
    const ownerEmail = `${unique()}@example.com`;
    const adminEmail = `${unique()}@example.com`;
    for (const [email, role] of [
      [ownerEmail, "OWNER"],
      [adminEmail, "ADMIN"],
    ] as const) {
      await prisma.user.create({
        data: {
          email,
          role,
          fullName: "Invoice test user",
          status: "ACTIVE",
          passwordHash: await bcrypt.hash(password, 10),
        },
      });
    }
    const owner = request.agent(app.getHttpServer());
    const admin = request.agent(app.getHttpServer());
    await owner
      .post("/auth/login")
      .send({ email: ownerEmail, password })
      .expect(200);
    await admin
      .post("/auth/login")
      .send({ email: adminEmail, password })
      .expect(200);
    await request(app.getHttpServer())
      .post("/admin/invoice-recognition")
      .expect(401);
    await admin.post("/admin/invoice-recognition").expect(403);
    await owner.post("/admin/invoice-recognition").expect(400);
  });
});

function unique(): string {
  return `auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

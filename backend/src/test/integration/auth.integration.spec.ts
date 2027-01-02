import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import * as bcrypt from "bcrypt";
import { AppModule } from "@/app.module";
import { AdminModule } from "@/admin/admin.module";
import { CatPhotoUrlService } from "@/cats/cat-photo-url.service";
import { createBucket, deleteBucket, getS3Client } from "@/test-utils/test-db";
import { PDFDocument } from "pdf-lib";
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

  it("restricts invoice recognition to admins and owners and validates uploads", async () => {
    const password = "OwnerPassword123!";
    const ownerEmail = `${unique()}@example.com`;
    const adminEmail = `${unique()}@example.com`;
    const staffEmail = `${unique()}@example.com`;
    for (const [email, role] of [
      [ownerEmail, "OWNER"],
      [adminEmail, "ADMIN"],
      [staffEmail, "STAFF"],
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
    const staff = request.agent(app.getHttpServer());
    await owner
      .post("/auth/login")
      .send({ email: ownerEmail, password })
      .expect(200);
    await admin
      .post("/auth/login")
      .send({ email: adminEmail, password })
      .expect(200);
    await staff
      .post("/auth/login")
      .send({ email: staffEmail, password })
      .expect(200);
    await request(app.getHttpServer())
      .post("/admin/invoice-recognition")
      .expect(401);
    await staff.post("/admin/invoice-recognition").expect(403);
    await admin.post("/admin/invoice-recognition").expect(400);
    await owner.post("/admin/invoice-recognition").expect(400);
  });

  it("imports a PDF once, creates the cat transactions and serves the original only within the partition", async () => {
    const password = "InvoicePassword123!";
    const passwordHash = await bcrypt.hash(password, 10);
    async function signIn(role: "ADMIN" | "OWNER" | "STAFF", isTest: boolean) {
      const user = await prisma.user.create({
        data: {
          email: `${unique()}@example.com`,
          fullName: "Invoice tester",
          role,
          isTest,
          passwordHash,
        },
      });
      const agent = request.agent(app.getHttpServer());
      await agent
        .post("/auth/login")
        .send({ email: user.email, password })
        .expect(200);
      return { user, agent };
    }

    const { user, agent: admin } = await signIn("ADMIN", true);
    const { user: ownerUser, agent: owner } = await signIn("OWNER", true);
    const { agent: otherPartition } = await signIn("ADMIN", false);
    const { agent: staff } = await signIn("STAFF", true);
    const clinic = await prisma.vetClinic.create({
      data: { name: unique(), isTest: true },
    });
    const organization = await prisma.organization.create({
      data: { name: unique(), responsibleUserId: user.id, isTest: true },
    });
    const cat = await prisma.cat.create({
      data: {
        name: unique(),
        isTest: true,
        currentLocation: { create: { name: unique(), isTest: true } },
      },
    });
    const document = await PDFDocument.create();
    document.addPage();
    const pdf = Buffer.from(await document.save());
    const positions = [
      {
        description: "Consultation",
        catId: cat.id,
        quantity: "1",
        unitPrice: "12.34",
        total: "12.34",
      },
      {
        description: "Medication",
        catId: cat.id,
        quantity: "2.5",
        unitPrice: "3.10",
        total: "7.75",
      },
    ];
    const submit = (agent: typeof admin, rows = positions) =>
      agent
        .post("/api/invoices")
        .field("vetClinicId", clinic.id)
        .field("organizationId", organization.id)
        .field("positions", JSON.stringify(rows))
        .attach("file", pdf, "vet-invoice.pdf");

    const storage = moduleRef
      .select(AdminModule)
      .get(CatPhotoUrlService, { strict: true });
    const originalBucket = storage.bucketName;
    const s3 = getS3Client();
    const bucket = await createBucket("invoice-http", s3);
    storage.bucketName = bucket;
    try {
      await request(app.getHttpServer()).get("/api/invoices").expect(401);
      await staff.get("/api/invoices").expect(403);
      await submit(staff).expect(403);
      await submit(admin, [{ ...positions[0], catId: "" }]).expect(400);
      await submit(admin, [{ ...positions[0], catId: "missing" }]).expect(404);
      expect(await storage.listPhotoObjects("invoices/")).toEqual([]);
      expect(
        (await prisma.vetClinic.findUniqueOrThrow({ where: { id: clinic.id } }))
          .version,
      ).toBe(0);
      expect(
        (
          await prisma.organization.findUniqueOrThrow({
            where: { id: organization.id },
          })
        ).version,
      ).toBe(0);

      const results = await Promise.all([submit(admin), submit(owner)]);
      expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
      const createdById = results[0].status === 201 ? user.id : ownerUser.id;
      const { id } = results.find((result) => result.status === 201)!.body as {
        id: string;
      };
      await submit(admin).expect(409);
      const saved = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: { catTransactions: true },
      });
      expect(saved).toMatchObject({
        vetClinicId: clinic.id,
        organizationId: organization.id,
        isTest: true,
        currency: "EUR",
        fileName: "vet-invoice.pdf",
      });
      expect(saved.pdfHash).toMatch(/^[a-f0-9]{64}$/);
      expect(
        saved.catTransactions.map((transaction) => [
          transaction.catId,
          transaction.description,
          transaction.total.toString(),
        ]),
      ).toEqual(
        expect.arrayContaining([
          [cat.id, "Consultation", "12.34"],
          [cat.id, "Medication", "7.75"],
        ]),
      );
      expect(saved.catTransactions).toHaveLength(2);
      for (const transaction of saved.catTransactions) {
        expect(transaction).toMatchObject({
          organizationId: organization.id,
          vetClinicId: clinic.id,
          invoiceId: id,
          createdById,
        });
      }
      expect(
        (await prisma.cat.findUniqueOrThrow({ where: { id: cat.id } }))
          .concurrencyToken,
      ).not.toBe(cat.concurrencyToken);
      expect(await storage.listPhotoObjects("invoices/")).toEqual([
        expect.objectContaining({ key: saved.pdfKey }),
      ]);
      const audit = await prisma.auditEvent.findMany({
        where: { invoiceId: id },
      });
      expect(audit).toHaveLength(3);
      expect(
        audit.filter((event) => event.eventType === "invoice_created"),
      ).toHaveLength(1);
      expect(
        audit
          .filter((event) => event.eventType === "cat_transaction_created")
          .map((event) => event.catTransactionId),
      ).toEqual(
        expect.arrayContaining(
          saved.catTransactions.map((transaction) => transaction.id),
        ),
      );
      expect(
        audit.every(
          (event) => event.oldValue === null && event.newValue === null,
        ),
      ).toBe(true);

      const standalone = await prisma.catTransaction.create({
        data: {
          catId: cat.id,
          organizationId: organization.id,
          vetClinicId: clinic.id,
          createdById: user.id,
          description: "Standalone transaction",
          quantity: 1,
          unitPrice: 5,
          total: 5,
        },
      });
      await prisma.auditEvent.create({
        data: {
          catId: cat.id,
          catTransactionId: standalone.id,
          actorUserId: user.id,
          isTest: true,
          eventType: "cat_transaction_created",
        },
      });
      await admin
        .get(`/api/cats/${cat.id}/history`)
        .expect(200)
        .expect(({ body }) => {
          expect(body.data).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                eventType: "cat_transaction_created",
                catTransaction: expect.objectContaining({
                  description: "Consultation",
                }),
              }),
              expect.objectContaining({
                eventType: "cat_transaction_created",
                catTransaction: {
                  id: standalone.id,
                  description: "Standalone transaction",
                  deleted: false,
                },
              }),
            ]),
          );
        });
      await staff
        .get(`/api/cats/${cat.id}/history`)
        .expect(200)
        .expect(({ body }) => {
          expect(body.data).toEqual([]);
        });
      await admin
        .get("/api/cats/history")
        .query({ limit: 100 })
        .expect(200)
        .expect(({ body }) => {
          expect(body.data).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                eventType: "invoice_created",
                invoice: { id, fileName: "vet-invoice.pdf", deleted: false },
              }),
            ]),
          );
        });

      await admin
        .get("/api/invoices")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).toEqual(
            expect.arrayContaining([expect.objectContaining({ id })]),
          );
          expect(body.clinics).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ id: clinic.id }),
            ]),
          );
          expect(body.organizations).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ id: organization.id }),
            ]),
          );
          expect(body.cats).toEqual(
            expect.arrayContaining([expect.objectContaining({ id: cat.id })]),
          );
        });
      await otherPartition
        .get("/api/invoices")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).not.toEqual(
            expect.arrayContaining([expect.objectContaining({ id })]),
          );
          expect(body.cats).not.toEqual(
            expect.arrayContaining([expect.objectContaining({ id: cat.id })]),
          );
        });
      await staff.get(`/api/invoices/${id}/pdf`).expect(403);
      await otherPartition.get(`/api/invoices/${id}/pdf`).expect(404);
      await owner
        .get(`/api/invoices/${id}/pdf`)
        .expect(200)
        .expect("Content-Type", /application\/pdf/)
        .expect("Content-Disposition", /attachment;.*vet-invoice\.pdf/)
        .expect(({ body }) => expect(body).toEqual(pdf));

      const invoicePath = `/api/invoices/${id}`;
      const detail = await admin.get(invoicePath).expect(200);
      expect(detail.body).toMatchObject({
        id,
        version: 0,
        fileName: "vet-invoice.pdf",
      });
      expect(detail.body.positions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            description: "Consultation",
            quantity: "1",
            unitPrice: "12.34",
            total: "12.34",
          }),
        ]),
      );
      const updatedClinic = await prisma.vetClinic.create({
        data: { name: unique(), isTest: true },
      });
      const updatedOrganization = await prisma.organization.create({
        data: { name: unique(), responsibleUserId: user.id, isTest: true },
      });
      const updatedCat = await prisma.cat.create({
        data: {
          name: unique(),
          nameNumber: 2,
          isTest: true,
          currentLocationId: cat.currentLocationId,
        },
      });
      const edit = {
        version: 0,
        vetClinicId: updatedClinic.id,
        organizationId: updatedOrganization.id,
        positions: saved.catTransactions.map((position) => ({
          id: position.id,
          catId: updatedCat.id,
          description: "Corrected treatment",
          quantity: "2",
          unitPrice: "10.11",
          total: "20.22",
        })),
      };
      await staff.get(invoicePath).expect(403);
      await staff.patch(invoicePath).send(edit).expect(403);
      await staff.delete(invoicePath).expect(403);
      await otherPartition.get(invoicePath).expect(404);
      await otherPartition.patch(invoicePath).send(edit).expect(404);
      await otherPartition.delete(invoicePath).expect(404);
      await admin
        .patch(invoicePath)
        .send({ ...edit, positions: [] })
        .expect(400);
      await owner.patch(invoicePath).send(edit).expect(200, { id });
      await admin.patch(invoicePath).send(edit).expect(409);
      const edited = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: { catTransactions: true },
      });
      expect(edited).toMatchObject({
        organizationId: updatedOrganization.id,
        vetClinicId: updatedClinic.id,
        pdfKey: saved.pdfKey,
        pdfHash: saved.pdfHash,
        version: 1,
      });
      expect(edited.catTransactions).toHaveLength(2);
      for (const transaction of edited.catTransactions) {
        expect(transaction).toMatchObject({
          catId: updatedCat.id,
          vetClinicId: updatedClinic.id,
          organizationId: updatedOrganization.id,
          createdById,
          version: 1,
        });
        expect(transaction.total.toString()).toBe("20.22");
      }
      const catChanges = await prisma.auditEvent.findMany({
        where: { invoiceId: id, eventType: "cat_transaction_cat_changed" },
        select: { catId: true, oldValue: true, newValue: true },
      });
      expect(catChanges).toHaveLength(4);
      expect(catChanges).toEqual(
        expect.arrayContaining([
          {
            catId: cat.id,
            oldValue: cat.name,
            newValue: `${updatedCat.name} #2`,
          },
          {
            catId: updatedCat.id,
            oldValue: cat.name,
            newValue: `${updatedCat.name} #2`,
          },
        ]),
      );
      await owner
        .get(`${invoicePath}/pdf`)
        .expect(200)
        .expect(({ body }) => expect(body).toEqual(pdf));
      await admin.delete(invoicePath).expect(204);
      await admin.delete(invoicePath).expect(404);
      await owner.get(invoicePath).expect(404);
      await owner.get(`${invoicePath}/pdf`).expect(404);
      await owner
        .get("/api/invoices")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).not.toEqual(
            expect.arrayContaining([expect.objectContaining({ id })]),
          );
        });
      const deleted = await prisma.invoice.findUniqueOrThrow({
        where: { id },
        include: { catTransactions: true },
      });
      expect(deleted).toMatchObject({
        version: 2,
        deletedAt: expect.any(Date),
      });
      expect(
        deleted.catTransactions.every(
          (transaction) =>
            transaction.version === 2 &&
            transaction.deletedAt?.getTime() === deleted.deletedAt?.getTime(),
        ),
      ).toBe(true);
      expect(
        await prisma.auditEvent.count({
          where: {
            invoiceId: id,
            eventType: { in: ["invoice_deleted", "cat_transaction_deleted"] },
            oldValue: null,
            newValue: null,
          },
        }),
      ).toBe(3);
      expect(await storage.listPhotoObjects("invoices/")).toEqual([
        expect.objectContaining({ key: saved.pdfKey }),
      ]);
      await owner
        .get("/api/invoices?includeDeleted=true")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).toContainEqual(
            expect.objectContaining({ id, deleted: true }),
          );
        });
      await otherPartition
        .get("/api/invoices?includeDeleted=true")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).not.toContainEqual(
            expect.objectContaining({ id }),
          );
        });
      const restorePath = `${invoicePath}/restore`;
      await staff.post(restorePath).expect(403);
      await otherPartition.post(restorePath).expect(404);
      const replacement = await submit(admin).expect(201);
      await submit(owner).expect(409);
      await owner.post(restorePath).expect(409);
      await admin.delete(`/api/invoices/${replacement.body.id}`).expect(204);

      await prisma.vetClinic.update({
        where: { id: updatedClinic.id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await owner.post(restorePath).expect(409);
      await owner.get(invoicePath).expect(404);
      expect(
        await prisma.catTransaction.count({
          where: { invoiceId: id, deletedAt: null },
        }),
      ).toBe(0);
      await prisma.vetClinic.update({
        where: { id: updatedClinic.id },
        data: { deletedAt: null, version: { increment: 1 } },
      });

      const restores = await Promise.all([
        owner.post(restorePath),
        admin.post(restorePath),
      ]);
      expect(
        restores.filter((response) => response.status === 200),
      ).toHaveLength(1);
      expect([404, 409]).toContain(
        restores.find((response) => response.status !== 200)?.status,
      );
      await owner
        .get(invoicePath)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({ id, version: 3 });
          expect(body.positions).toHaveLength(2);
        });
      await owner
        .get(`${invoicePath}/pdf`)
        .expect(200)
        .expect(({ body }) => expect(body).toEqual(pdf));
      await owner
        .get("/api/invoices")
        .expect(200)
        .expect(({ body }) => {
          expect(body.invoices).toContainEqual(
            expect.objectContaining({ id, deleted: false }),
          );
        });
      expect(
        await prisma.auditEvent.count({
          where: {
            invoiceId: id,
            eventType: { in: ["invoice_restored", "cat_transaction_restored"] },
            oldValue: null,
            newValue: null,
          },
        }),
      ).toBe(3);
      await admin
        .get(`/api/cats/${updatedCat.id}/history`)
        .expect(200)
        .expect(({ body }) => {
          expect(body.data).toContainEqual(
            expect.objectContaining({
              eventType: "cat_transaction_restored",
              catTransaction: expect.objectContaining({ deleted: false }),
            }),
          );
        });
    } finally {
      storage.bucketName = originalBucket;
      await deleteBucket(bucket, s3);
      s3.destroy();
    }
  });
});

function unique(): string {
  return `auth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

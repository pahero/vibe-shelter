ALTER TABLE "Organization"
    ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "deletedAt" TIMESTAMP(3),
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

UPDATE "Organization" SET "isTest" = "User"."isTest"
FROM "User" WHERE "Organization"."responsibleUserId" = "User"."id";

ALTER TABLE "VetClinic"
    ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "deletedAt" TIMESTAMP(3),
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "AuditEvent" ADD COLUMN "organizationId" TEXT, ADD COLUMN "vetClinicId" TEXT;
CREATE INDEX "Organization_isTest_deletedAt_idx" ON "Organization"("isTest", "deletedAt");
CREATE INDEX "VetClinic_isTest_deletedAt_idx" ON "VetClinic"("isTest", "deletedAt");
CREATE INDEX "AuditEvent_organizationId_idx" ON "AuditEvent"("organizationId");
CREATE INDEX "AuditEvent_vetClinicId_idx" ON "AuditEvent"("vetClinicId");
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_vetClinicId_fkey"
    FOREIGN KEY ("vetClinicId") REFERENCES "VetClinic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

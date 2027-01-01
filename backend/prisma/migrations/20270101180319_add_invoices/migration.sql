-- DropIndex
DROP INDEX "TaskNotification_treatmentId_idx";

-- AlterTable
ALTER TABLE "AuditEvent" ADD COLUMN     "catTransactionId" TEXT,
ADD COLUMN     "invoiceId" TEXT;

-- AlterTable
ALTER TABLE "Cat" ALTER COLUMN "concurrencyToken" DROP DEFAULT;

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "vetClinicId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pdfHash" TEXT NOT NULL,
    "pdfKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'EUR',
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cat_transactions" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT,
    "catId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vetClinicId" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cat_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_pdfKey_key" ON "Invoice"("pdfKey");

-- CreateIndex
CREATE INDEX "Invoice_vetClinicId_idx" ON "Invoice"("vetClinicId");

-- CreateIndex
CREATE INDEX "Invoice_organizationId_idx" ON "Invoice"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_isTest_pdfHash_key" ON "Invoice"("isTest", "pdfHash") WHERE ("deletedAt" IS NULL);

-- CreateIndex
CREATE INDEX "cat_transactions_invoiceId_idx" ON "cat_transactions"("invoiceId");

-- CreateIndex
CREATE INDEX "cat_transactions_catId_idx" ON "cat_transactions"("catId");

-- CreateIndex
CREATE INDEX "cat_transactions_cat_active_order_idx" ON "cat_transactions"("catId", "deletedAt", "createdAt", "id");

-- CreateIndex
CREATE INDEX "cat_transactions_organizationId_idx" ON "cat_transactions"("organizationId");

-- CreateIndex
CREATE INDEX "cat_transactions_vetClinicId_idx" ON "cat_transactions"("vetClinicId");

-- CreateIndex
CREATE INDEX "cat_transactions_created_by_id_idx" ON "cat_transactions"("created_by_id");

-- CreateIndex
CREATE INDEX "AuditEvent_invoiceId_idx" ON "AuditEvent"("invoiceId");

-- CreateIndex
CREATE INDEX "AuditEvent_catTransactionId_idx" ON "AuditEvent"("catTransactionId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_vetClinicId_fkey" FOREIGN KEY ("vetClinicId") REFERENCES "VetClinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transactions" ADD CONSTRAINT "cat_transactions_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transactions" ADD CONSTRAINT "cat_transactions_catId_fkey" FOREIGN KEY ("catId") REFERENCES "Cat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transactions" ADD CONSTRAINT "cat_transactions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transactions" ADD CONSTRAINT "cat_transactions_vetClinicId_fkey" FOREIGN KEY ("vetClinicId") REFERENCES "VetClinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cat_transactions" ADD CONSTRAINT "cat_transactions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_catTransactionId_fkey" FOREIGN KEY ("catTransactionId") REFERENCES "cat_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

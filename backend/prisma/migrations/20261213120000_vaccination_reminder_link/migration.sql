ALTER TABLE "CatTask" ADD COLUMN "vaccinationId" TEXT;
CREATE INDEX "CatTask_vaccinationId_idx" ON "CatTask"("vaccinationId");
ALTER TABLE "CatTask" ADD CONSTRAINT "CatTask_vaccinationId_fkey" FOREIGN KEY ("vaccinationId") REFERENCES "Vaccination"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CatTask" DROP CONSTRAINT "CatTask_vaccinationId_fkey";
ALTER TABLE "CatTask" ADD CONSTRAINT "CatTask_vaccinationId_fkey" FOREIGN KEY ("vaccinationId") REFERENCES "Vaccination"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Location" ADD COLUMN "isFavorite" BOOLEAN NOT NULL DEFAULT false;

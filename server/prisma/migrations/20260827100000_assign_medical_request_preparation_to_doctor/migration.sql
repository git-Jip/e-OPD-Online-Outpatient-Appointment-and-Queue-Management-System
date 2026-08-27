ALTER TABLE "MedicalRequest"
ADD COLUMN "releasedByDoctorId" UUID,
ADD COLUMN "documentUploadedByDoctorId" UUID;

UPDATE "MedicalRequest" AS request
SET "releasedByDoctorId" = appointment."doctorId"
FROM "Appointment" AS appointment
WHERE request."appointmentId" = appointment."id"
  AND request."releasedBySecretaryId" IS NOT NULL;

UPDATE "MedicalRequest" AS request
SET "documentUploadedByDoctorId" = appointment."doctorId"
FROM "Appointment" AS appointment
WHERE request."appointmentId" = appointment."id"
  AND request."documentUploadedBySecretaryId" IS NOT NULL;

CREATE INDEX "MedicalRequest_releasedByDoctorId_idx"
ON "MedicalRequest"("releasedByDoctorId");

CREATE INDEX "MedicalRequest_documentUploadedByDoctorId_idx"
ON "MedicalRequest"("documentUploadedByDoctorId");

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_releasedByDoctorId_fkey"
FOREIGN KEY ("releasedByDoctorId") REFERENCES "DoctorProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_documentUploadedByDoctorId_fkey"
FOREIGN KEY ("documentUploadedByDoctorId") REFERENCES "DoctorProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MedicalRequest"
DROP CONSTRAINT "MedicalRequest_releasedBySecretaryId_fkey",
DROP CONSTRAINT "MedicalRequest_documentUploadedBySecretaryId_fkey",
DROP CONSTRAINT "MedicalRequest_approvedByDoctorId_fkey";

DROP INDEX "MedicalRequest_releasedBySecretaryId_idx";
DROP INDEX "MedicalRequest_documentUploadedBySecretaryId_idx";
DROP INDEX "MedicalRequest_approvedByDoctorId_idx";

ALTER TABLE "MedicalRequest"
DROP COLUMN "releasedBySecretaryId",
DROP COLUMN "documentUploadedBySecretaryId",
DROP COLUMN "approvedByDoctorId";

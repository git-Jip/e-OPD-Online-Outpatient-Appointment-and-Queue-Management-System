ALTER TYPE "MedicalRequestStatus" ADD VALUE 'REJECTED';

ALTER TABLE "MedicalRequest"
ADD COLUMN "reviewedBySecretaryId" UUID,
ADD COLUMN "releasedBySecretaryId" UUID,
ADD COLUMN "rejectionReason" VARCHAR(500),
ADD COLUMN "reviewedAt" TIMESTAMP(3),
ADD COLUMN "releasedAt" TIMESTAMP(3);

CREATE INDEX "MedicalRequest_reviewedBySecretaryId_idx"
ON "MedicalRequest"("reviewedBySecretaryId");

CREATE INDEX "MedicalRequest_releasedBySecretaryId_idx"
ON "MedicalRequest"("releasedBySecretaryId");

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_reviewedBySecretaryId_fkey"
FOREIGN KEY ("reviewedBySecretaryId") REFERENCES "DoctorSecretaryProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_releasedBySecretaryId_fkey"
FOREIGN KEY ("releasedBySecretaryId") REFERENCES "DoctorSecretaryProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

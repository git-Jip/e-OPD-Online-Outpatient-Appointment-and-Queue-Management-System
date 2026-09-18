ALTER TABLE "MedicalRequest"
ADD COLUMN "documentIssuedDate" DATE,
ADD COLUMN "documentValidUntil" DATE;

UPDATE "MedicalRequest"
SET "documentIssuedDate" = COALESCE(
  "documentUploadedAt"::date,
  "releasedAt"::date,
  "createdAt"::date
)
WHERE "requestType" = 'MEDICAL_CERTIFICATE'
  AND "documentStoragePath" IS NOT NULL;

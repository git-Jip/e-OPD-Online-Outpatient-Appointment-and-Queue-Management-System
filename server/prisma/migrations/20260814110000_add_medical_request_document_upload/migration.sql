ALTER TABLE "MedicalRequest"
ADD COLUMN "documentFileName" VARCHAR(255),
ADD COLUMN "documentMimeType" VARCHAR(100),
ADD COLUMN "documentFileSize" BIGINT,
ADD COLUMN "documentStoragePath" VARCHAR(500),
ADD COLUMN "documentUploadedAt" TIMESTAMP(3),
ADD COLUMN "documentUploadedBySecretaryId" UUID;

CREATE INDEX "MedicalRequest_documentUploadedBySecretaryId_idx"
ON "MedicalRequest"("documentUploadedBySecretaryId");

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_documentUploadedBySecretaryId_fkey"
FOREIGN KEY ("documentUploadedBySecretaryId") REFERENCES "DoctorSecretaryProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

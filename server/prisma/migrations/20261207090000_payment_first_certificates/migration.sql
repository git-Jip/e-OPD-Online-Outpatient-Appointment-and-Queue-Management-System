BEGIN;
CREATE TYPE "MedicalCertificateKind" AS ENUM ('PROOF_OF_VISIT', 'DOCTOR_CERTIFICATE');
ALTER TABLE "MedicalRequest"
  ADD COLUMN "certificateKind" "MedicalCertificateKind",
  ADD COLUMN "requiresPaymentFirst" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "submissionKey" UUID,
  ADD COLUMN "refundRequestedAt" TIMESTAMP(3),
  ADD COLUMN "refundCompletedAt" TIMESTAMP(3),
  ADD COLUMN "refundReference" VARCHAR(150);
CREATE UNIQUE INDEX "MedicalRequest_submissionKey_key" ON "MedicalRequest"("submissionKey");
ALTER TABLE "MedicalCertificateVersion"
  ALTER COLUMN "generatedByDoctorId" DROP NOT NULL,
  ADD COLUMN "isSystemGenerated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MedicalCertificateVersion" ADD CONSTRAINT "MedicalCertificateVersion_issuer_check"
  CHECK (("isSystemGenerated" AND "generatedByDoctorId" IS NULL AND "certificateId" IS NULL)
    OR (NOT "isSystemGenerated" AND "generatedByDoctorId" IS NOT NULL));
COMMIT;

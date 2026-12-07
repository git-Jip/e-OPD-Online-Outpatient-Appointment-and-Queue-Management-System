-- Prefer reverting the application and retaining these additive columns.
-- Never remove issued proofs, requests, refund evidence, or payment history.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "MedicalRequest" WHERE "requiresPaymentFirst" OR "certificateKind" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "MedicalCertificateVersion" WHERE "isSystemGenerated") THEN
    RAISE EXCEPTION 'Preserve new certificate and payment evidence; revert application only.';
  END IF;
END $$;
ALTER TABLE "MedicalCertificateVersion" DROP CONSTRAINT "MedicalCertificateVersion_issuer_check",
  DROP COLUMN "isSystemGenerated", ALTER COLUMN "generatedByDoctorId" SET NOT NULL;
DROP INDEX "MedicalRequest_submissionKey_key";
ALTER TABLE "MedicalRequest" DROP COLUMN "certificateKind", DROP COLUMN "requiresPaymentFirst",
  DROP COLUMN "submissionKey", DROP COLUMN "refundRequestedAt", DROP COLUMN "refundCompletedAt", DROP COLUMN "refundReference";
DROP TYPE "MedicalCertificateKind";
COMMIT;

ALTER TABLE "MedicalRequest"
ADD COLUMN "certificateDraft" JSONB,
ADD COLUMN "certificateRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "MedicalCertificateVersion" (
  "id" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  "certificateNumber" VARCHAR(60) NOT NULL,
  "verificationTokenHash" VARCHAR(64) NOT NULL,
  "snapshot" JSONB NOT NULL,
  "documentStoragePath" VARCHAR(500) NOT NULL,
  "generatedByDoctorId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MedicalCertificateVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MedicalCertificateVersion_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MedicalRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalCertificateVersion_generatedByDoctorId_fkey" FOREIGN KEY ("generatedByDoctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MedicalCertificateVersion_certificateNumber_key" ON "MedicalCertificateVersion"("certificateNumber");
CREATE UNIQUE INDEX "MedicalCertificateVersion_verificationTokenHash_key" ON "MedicalCertificateVersion"("verificationTokenHash");
CREATE INDEX "MedicalCertificateVersion_requestId_createdAt_idx" ON "MedicalCertificateVersion"("requestId", "createdAt");
ALTER TABLE "MedicalCertificateVersion" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MedicalCertificateVersion" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "MedicalCertificateVersion" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "MedicalCertificateVersion" FROM authenticated;
  END IF;
END $$;

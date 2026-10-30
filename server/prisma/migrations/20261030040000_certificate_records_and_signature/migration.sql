CREATE TYPE "MedicalCertificateStatus" AS ENUM ('DRAFT', 'READY_FOR_RELEASE', 'ISSUED');
ALTER TABLE "DoctorProfile" ADD COLUMN "certificateSignature" JSONB,
  ADD COLUMN "certificateSignatureRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MedicalRequest" ADD COLUMN "doctorId" UUID,
  ADD COLUMN "isDoctorCreated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MedicalRequest" ADD CONSTRAINT "MedicalRequest_doctorId_fkey"
  FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "MedicalRequest_doctorId_status_idx" ON "MedicalRequest"("doctorId", "status");
UPDATE "MedicalRequest" r SET "doctorId" = a."doctorId" FROM "Appointment" a WHERE a.id = r."appointmentId";
UPDATE "MedicalRequest" r SET "isDoctorCreated" = true WHERE EXISTS (
  SELECT 1 FROM "AuditLog" l WHERE l."entityId" = r.id::text AND l.action = 'MEDICAL_CERTIFICATE_CREATED_BY_DOCTOR'
);
CREATE TABLE "MedicalCertificate" (
  "id" UUID NOT NULL, "doctorId" UUID NOT NULL, "patientId" UUID NOT NULL,
  "appointmentId" UUID, "requestId" UUID, "status" "MedicalCertificateStatus" NOT NULL DEFAULT 'DRAFT',
  "purpose" VARCHAR(500) NOT NULL, "deliveryMethod" "MedicalRequestDeliveryMethod" NOT NULL DEFAULT 'ONLINE',
  "draft" JSONB, "revision" INTEGER NOT NULL DEFAULT 0, "documentStoragePath" VARCHAR(500),
  "issuedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MedicalCertificate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MedicalCertificate_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalCertificate_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MedicalCertificate_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "MedicalCertificate_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MedicalRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MedicalCertificate_requestId_key" ON "MedicalCertificate"("requestId");
CREATE INDEX "MedicalCertificate_doctorId_status_updatedAt_idx" ON "MedicalCertificate"("doctorId", "status", "updatedAt");
CREATE INDEX "MedicalCertificate_patientId_idx" ON "MedicalCertificate"("patientId");
CREATE INDEX "MedicalCertificate_appointmentId_idx" ON "MedicalCertificate"("appointmentId");
INSERT INTO "MedicalCertificate" (id,"doctorId","patientId","appointmentId","requestId",status,purpose,"deliveryMethod",draft,revision,"documentStoragePath","issuedAt","createdAt","updatedAt")
SELECT r.id,r."doctorId",r."patientId",r."appointmentId",r.id,
  (CASE WHEN r.status = 'RELEASED' THEN 'ISSUED' WHEN r.status = 'READY_FOR_RELEASE' THEN 'READY_FOR_RELEASE' ELSE 'DRAFT' END)::"MedicalCertificateStatus",
  r.purpose,r."deliveryMethod",r."certificateDraft",r."certificateRevision",r."documentStoragePath",r."releasedAt",r."createdAt",r."updatedAt"
FROM "MedicalRequest" r WHERE r."requestType" = 'MEDICAL_CERTIFICATE' AND r."doctorId" IS NOT NULL
AND (r."certificateDraft" IS NOT NULL OR r."isDoctorCreated" OR EXISTS(SELECT 1 FROM "MedicalCertificateVersion" v WHERE v."requestId" = r.id));
ALTER TABLE "MedicalCertificateVersion" ADD COLUMN "certificateId" UUID;
UPDATE "MedicalCertificateVersion" v SET "certificateId" = c.id FROM "MedicalCertificate" c WHERE c."requestId" = v."requestId";
ALTER TABLE "MedicalCertificateVersion" ADD CONSTRAINT "MedicalCertificateVersion_certificateId_fkey"
  FOREIGN KEY ("certificateId") REFERENCES "MedicalCertificate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "MedicalCertificateVersion_certificateId_createdAt_idx" ON "MedicalCertificateVersion"("certificateId", "createdAt");
ALTER TABLE "MedicalCertificate" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MedicalCertificate" FROM PUBLIC;
-- Doctor profiles, including reusable signatures, are read through the authorized server API.
REVOKE SELECT ON TABLE "DoctorProfile" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "MedicalCertificate" FROM anon;
    REVOKE SELECT ON TABLE "DoctorProfile" FROM anon;
    REVOKE SELECT ("certificateSignature", "certificateSignatureRevision") ON "DoctorProfile" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "MedicalCertificate" FROM authenticated;
    REVOKE SELECT ON TABLE "DoctorProfile" FROM authenticated;
    REVOKE SELECT ("certificateSignature", "certificateSignatureRevision") ON "DoctorProfile" FROM authenticated;
  END IF;
END $$;

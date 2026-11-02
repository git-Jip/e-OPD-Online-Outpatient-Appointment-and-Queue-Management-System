-- No backfill: only a newly returned provider invitation identity authorizes
-- a patient to receive the exact record selected by OPD staff.
CREATE TABLE "PatientInvitation" (
  "id" UUID NOT NULL,
  "authUserId" UUID NOT NULL,
  "invitedEmail" VARCHAR(255) NOT NULL,
  "targetPatientId" UUID NOT NULL,
  "issuedByUserId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "consumedByUserId" UUID,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatientInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientInvitation_consumption_check" CHECK
    (("consumedAt" IS NULL) = ("consumedByUserId" IS NULL)),
  CONSTRAINT "PatientInvitation_targetPatientId_fkey" FOREIGN KEY ("targetPatientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientInvitation_issuedByUserId_fkey" FOREIGN KEY ("issuedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientInvitation_consumedByUserId_fkey" FOREIGN KEY ("consumedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientInvitation_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PatientInvitation_authUserId_key" ON "PatientInvitation"("authUserId");
CREATE INDEX "PatientInvitation_targetPatientId_expiresAt_idx" ON "PatientInvitation"("targetPatientId", "expiresAt");
CREATE INDEX "PatientInvitation_issuedByUserId_createdAt_idx" ON "PatientInvitation"("issuedByUserId", "createdAt");

-- Server database connections alone may read or write this ownership authority.
ALTER TABLE "PatientInvitation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PatientInvitation" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PatientInvitation" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PatientInvitation" FROM authenticated;
  END IF;
END $$;

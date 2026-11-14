CREATE TYPE "PatientFeedbackStatus" AS ENUM ('PENDING_REVIEW', 'REVIEWED_PRIVATE', 'PUBLISHED', 'HIDDEN');

CREATE TABLE "PatientFeedbackPolicy" (
  "id" INTEGER NOT NULL PRIMARY KEY,
  "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "PatientFeedbackPolicy" ("id") VALUES (1);

CREATE TABLE "PatientFeedbackPrompt" (
  "userId" UUID NOT NULL PRIMARY KEY,
  "dismissedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PatientFeedbackPrompt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PatientFeedback" (
  "id" UUID NOT NULL PRIMARY KEY,
  "submittedById" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "appointmentId" UUID NOT NULL,
  "rating" SMALLINT NOT NULL CHECK ("rating" BETWEEN 1 AND 5),
  "comment" VARCHAR(1000),
  "publicationConsent" BOOLEAN NOT NULL DEFAULT false,
  "status" "PatientFeedbackStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "revision" INTEGER NOT NULL DEFAULT 0,
  "moderationNote" VARCHAR(1000),
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PatientFeedback_publication_consent_check" CHECK ("status" <> 'PUBLISHED' OR "publicationConsent" = true),
  CONSTRAINT "PatientFeedback_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientFeedback_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientFeedback_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientFeedback_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PatientFeedback_submittedById_key" ON "PatientFeedback"("submittedById");
CREATE UNIQUE INDEX "PatientFeedback_patientId_key" ON "PatientFeedback"("patientId");
CREATE UNIQUE INDEX "PatientFeedback_appointmentId_key" ON "PatientFeedback"("appointmentId");
CREATE INDEX "PatientFeedback_status_createdAt_idx" ON "PatientFeedback"("status", "createdAt");
CREATE INDEX "PatientFeedback_createdAt_idx" ON "PatientFeedback"("createdAt");

-- Only the server may read originals, change moderation, or reset invitations.
ALTER TABLE "PatientFeedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatientFeedbackPrompt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatientFeedbackPolicy" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "PatientFeedback", "PatientFeedbackPrompt", "PatientFeedbackPolicy" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "PatientFeedback", "PatientFeedbackPrompt", "PatientFeedbackPolicy" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "PatientFeedback", "PatientFeedbackPrompt", "PatientFeedbackPolicy" FROM authenticated;
  END IF;
END $$;

INSERT INTO "Permission" ("id", "code", "name", "description", "createdAt", "updatedAt")
VALUES (gen_random_uuid(), 'MANAGE_PATIENT_FEEDBACK', 'Manage patient feedback', 'Review and publish consented patient booking feedback.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("roleId", "permissionId", "grantedAt")
SELECT r.id, p.id, CURRENT_TIMESTAMP FROM "Role" r CROSS JOIN "Permission" p
WHERE r.code = 'ADMIN' AND p.code = 'MANAGE_PATIENT_FEEDBACK'
ON CONFLICT DO NOTHING;

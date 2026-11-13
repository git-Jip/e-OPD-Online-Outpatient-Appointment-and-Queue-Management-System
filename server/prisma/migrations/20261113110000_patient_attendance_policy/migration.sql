BEGIN;

CREATE TYPE "PatientNoShowReason" AS ENUM ('ARRIVAL_GRACE_EXPIRED', 'QUEUE_ABSENCE_CONFIRMED');

CREATE TABLE "PatientAttendancePolicy" (
  "id" INTEGER NOT NULL,
  "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatientAttendancePolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientAttendancePolicy_singleton" CHECK ("id" = 1)
);
INSERT INTO "PatientAttendancePolicy" ("id") VALUES (1);

CREATE TABLE "PatientBookingRestriction" (
  "id" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "liftedAt" TIMESTAMP(3),
  "liftReason" VARCHAR(500),
  CONSTRAINT "PatientBookingRestriction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientBookingRestriction_patientId_fkey" FOREIGN KEY ("patientId")
    REFERENCES "PatientProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PatientNoShowStrike" (
  "appointmentId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "restrictionId" UUID,
  "reason" "PatientNoShowReason" NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "excusedAt" TIMESTAMP(3),
  "excuseReason" VARCHAR(500),
  CONSTRAINT "PatientNoShowStrike_pkey" PRIMARY KEY ("appointmentId"),
  CONSTRAINT "PatientNoShowStrike_appointmentId_fkey" FOREIGN KEY ("appointmentId")
    REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PatientNoShowStrike_patientId_fkey" FOREIGN KEY ("patientId")
    REFERENCES "PatientProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PatientNoShowStrike_restrictionId_fkey" FOREIGN KEY ("restrictionId")
    REFERENCES "PatientBookingRestriction"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "PatientBookingRestriction_patientId_startsAt_idx"
  ON "PatientBookingRestriction"("patientId", "startsAt");
CREATE INDEX "PatientNoShowStrike_patientId_occurredAt_idx"
  ON "PatientNoShowStrike"("patientId", "occurredAt");
CREATE INDEX "PatientNoShowStrike_restrictionId_idx"
  ON "PatientNoShowStrike"("restrictionId");

ALTER TABLE "PatientAttendancePolicy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatientNoShowStrike" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PatientBookingRestriction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PatientAttendancePolicy", "PatientNoShowStrike", "PatientBookingRestriction" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PatientAttendancePolicy", "PatientNoShowStrike", "PatientBookingRestriction" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PatientAttendancePolicy", "PatientNoShowStrike", "PatientBookingRestriction" FROM authenticated;
  END IF;
END $$;

COMMIT;

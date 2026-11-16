CREATE TABLE "HospitalBackupRun" (
  "scheduledAt" TIMESTAMPTZ(3) NOT NULL PRIMARY KEY,
  "snapshotId" VARCHAR(80) NOT NULL UNIQUE,
  "capturedAt" TIMESTAMPTZ(3),
  "snapshotBytes" BIGINT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastAttemptAt" TIMESTAMPTZ(3),
  "retryAt" TIMESTAMPTZ(3),
  "localVerifiedAt" TIMESTAMPTZ(3),
  "offsiteVerifiedAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  "localPrunedAt" TIMESTAMPTZ(3),
  "offsitePrunedAt" TIMESTAMPTZ(3),
  "captureFailure" VARCHAR(80),
  "localFailure" VARCHAR(80),
  "offsiteFailure" VARCHAR(80),
  "maintenanceAt" TIMESTAMPTZ(3),
  "maintenanceFailure" VARCHAR(80),
  "localStoredBytes" BIGINT,
  "offsiteStoredBytes" BIGINT,
  CONSTRAINT "HospitalBackupRun_attemptCount_check" CHECK ("attemptCount" >= 0),
  CONSTRAINT "HospitalBackupRun_completedAt_check" CHECK (
    "completedAt" IS NULL OR ("localVerifiedAt" IS NOT NULL AND "offsiteVerifiedAt" IS NOT NULL)
  )
);

CREATE INDEX "HospitalBackupRun_capturedAt_idx" ON "HospitalBackupRun" ("capturedAt");

ALTER TABLE "HospitalBackupRun" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "HospitalBackupRun" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "HospitalBackupRun" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "HospitalBackupRun" FROM authenticated;
  END IF;
END $$;

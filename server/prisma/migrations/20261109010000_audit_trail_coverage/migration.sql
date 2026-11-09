BEGIN;
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILED', 'DENIED', 'UNKNOWN');
ALTER TABLE "AuditLog"
  ADD COLUMN "actorRole" VARCHAR(50),
  ADD COLUMN "actorLabel" VARCHAR(350),
  ADD COLUMN "outcome" "AuditOutcome" NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN "reason" VARCHAR(500),
  ADD COLUMN "changedFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "requestId" UUID,
  ADD COLUMN "eventKey" VARCHAR(100);
-- Old rows lack reliable role-at-event and outcome evidence. Do not invent it.
ALTER TABLE "AuditLog" ALTER COLUMN "outcome" SET DEFAULT 'SUCCESS';
CREATE UNIQUE INDEX "AuditLog_eventKey_key" ON "AuditLog"("eventKey");
CREATE INDEX "AuditLog_createdAt_id_idx" ON "AuditLog"("createdAt", "id");
CREATE INDEX "AuditLog_outcome_createdAt_id_idx" ON "AuditLog"("outcome", "createdAt", "id");
CREATE INDEX "AuditLog_actorRole_createdAt_id_idx" ON "AuditLog"("actorRole", "createdAt", "id");
-- The application API is the only supported reader/writer. Direct browser
-- Data API roles must not read, amend or delete hospital audit records.
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "AuditLog" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "AuditLog" FROM authenticated;
  END IF;
END $$;
COMMIT;

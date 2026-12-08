-- Prefer retaining these additive columns when rolling back application code.
-- A physical rollback is allowed only before a non-default policy is saved.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "DoctorProfile" WHERE "priorityInterval" <> 3)
    OR EXISTS (SELECT 1 FROM "QueueSession" WHERE "priorityInterval" <> 3) THEN
    RAISE EXCEPTION 'Preserve configured priority intervals; do not drop policy history.';
  END IF;
END $$;
ALTER TABLE "QueueSession" DROP COLUMN "priorityInterval";
ALTER TABLE "DoctorProfile" DROP COLUMN "priorityInterval";
COMMIT;

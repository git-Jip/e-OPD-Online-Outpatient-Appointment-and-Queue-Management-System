BEGIN;
LOCK TABLE "OfflineGrantActivation" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineGrantActivation" WHERE "persistenceVerified" = FALSE) THEN
    RAISE EXCEPTION 'Best-effort offline activation evidence exists; rollback refused' USING ERRCODE = '23514';
  END IF;
END $$;
ALTER TABLE "OfflineGrantActivation" DROP COLUMN "persistenceVerified";
COMMIT;

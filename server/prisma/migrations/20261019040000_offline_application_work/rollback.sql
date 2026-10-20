BEGIN;
LOCK TABLE "OfflineApplicationWork" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineApplicationWork") THEN
    RAISE EXCEPTION 'Offline application progress exists; preserve pending work and refuse rollback' USING ERRCODE = '23514';
  END IF;
END $$;
DROP TABLE "OfflineApplicationWork";
DROP FUNCTION "offline_application_work_preserve"();
COMMIT;

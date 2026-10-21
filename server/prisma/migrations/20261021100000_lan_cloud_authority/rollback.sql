-- Application rollback guard only: retain all new tables, counters and evidence.
-- Never execute a destructive down migration to release clinic ownership.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM "LanClinicScope" WHERE state <> 'UNPREPARED' OR epoch <> 1 OR checkpoint <> 0)
   OR EXISTS (SELECT 1 FROM "LanPreparation") THEN
   RAISE EXCEPTION 'LAN application rollback refused: reconcile and hand over prepared scopes first';
 END IF;
END $$;
COMMIT;

BEGIN;
LOCK TABLE "OfflineAuthorityChallenge", "OfflineGrantActivation" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineAuthorityChallenge") OR EXISTS (SELECT 1 FROM "OfflineGrantActivation") THEN
    RAISE EXCEPTION 'Offline preparation/recovery evidence exists; rollback refused' USING ERRCODE = '23514';
  END IF;
END $$;
DROP TABLE "OfflineGrantActivation";
DROP TABLE "OfflineAuthorityChallenge";
DROP FUNCTION "offline_preparation_immutable"();
DROP FUNCTION "offline_activation_validate"();
COMMIT;

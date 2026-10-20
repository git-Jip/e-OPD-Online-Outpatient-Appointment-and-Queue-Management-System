BEGIN;
-- Only a never-used schema can be rolled back. Preserve clinical evidence.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineHistoryDiagnosisNote" LIMIT 1) THEN
    RAISE EXCEPTION 'Cannot roll back retained doctor history notes' USING ERRCODE = '23514';
  END IF;
END $$;
DROP TABLE "OfflineHistoryDiagnosisNote";
DROP FUNCTION "offline_history_diagnosis_note_preserve"();
COMMIT;

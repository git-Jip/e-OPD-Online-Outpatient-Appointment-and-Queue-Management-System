-- Normal rollback disables capture and keeps receipts and all pending payloads.
-- This contraction is permitted only before any evidence has been received.
BEGIN;
LOCK TABLE "OfflineActionReceipt", "OfflinePatientRegistrationDraft", "OfflineConsultationHistory",
  "OfflineDiagnosisDraft", "OfflineBillDraft", "OfflineCashCapture" IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineActionReceipt")
    OR EXISTS (SELECT 1 FROM "OfflinePatientRegistrationDraft")
    OR EXISTS (SELECT 1 FROM "OfflineConsultationHistory")
    OR EXISTS (SELECT 1 FROM "OfflineDiagnosisDraft")
    OR EXISTS (SELECT 1 FROM "OfflineBillDraft")
    OR EXISTS (SELECT 1 FROM "OfflineCashCapture") THEN
    RAISE EXCEPTION 'Offline evidence or replay tombstones exist; preserve recovery and draining support';
  END IF;
END $$;
-- No CASCADE: future dependencies must refuse contraction too.
DROP TABLE "OfflinePatientRegistrationDraft", "OfflineConsultationHistory", "OfflineDiagnosisDraft",
  "OfflineBillDraft", "OfflineCashCapture", "OfflineActionReceipt";
DROP FUNCTION "offline_receipt_payload_required"();
DROP FUNCTION "offline_staging_guard"();
DROP FUNCTION "offline_receipt_guard"();
DROP FUNCTION "offline_bill_snapshot_valid"(jsonb);
DROP INDEX "OfflineGrant_receipt_identity_key";
DROP TYPE "OfflineActionState";
COMMIT;

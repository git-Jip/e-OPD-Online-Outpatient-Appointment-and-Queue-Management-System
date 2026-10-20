-- Contraction is for an unused installation only. Disable new capture first.
-- Pending work, recovery envelopes and all authority history must be retained.
BEGIN;
LOCK TABLE "OfflineQueueClaim", "OfflineAccessGrant", "OfflineVaultRecoveryEnvelope", "OfflineDevice"
  IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineDevice")
     OR EXISTS (SELECT 1 FROM "OfflineAccessGrant")
     OR EXISTS (SELECT 1 FROM "OfflineVaultRecoveryEnvelope")
     OR EXISTS (SELECT 1 FROM "OfflineQueueClaim") THEN
    RAISE EXCEPTION 'Offline authority data exists; disable capture and preserve recovery/drain support';
  END IF;
END $$;
-- No CASCADE: future receipt/staging foreign keys must also prevent removal.
DROP TABLE "OfflineQueueClaim", "OfflineAccessGrant", "OfflineVaultRecoveryEnvelope", "OfflineDevice";
DROP FUNCTION "offline_claim_validate_insert"();
DROP FUNCTION "offline_authority_immutable"();
DROP INDEX "QueueSession_offline_identity_key";
DROP TYPE "OfflineQueueClaimReleaseReason";
COMMIT;

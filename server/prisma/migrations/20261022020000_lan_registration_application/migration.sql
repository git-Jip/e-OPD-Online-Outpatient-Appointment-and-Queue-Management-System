BEGIN;
ALTER TABLE "LanOperationReceipt" ADD COLUMN kind VARCHAR(40);
ALTER TABLE "LanOperationReceipt" ADD CONSTRAINT "LanReceipt_kind" CHECK (kind IS NULL OR kind IN (
  'LOCAL_QUEUE_COMMAND','LOCAL_DIAGNOSIS_SAVED','LOCAL_VISIT_COMPLETED','LOCAL_REGISTRATION_DRAFT_SAVED','LOCAL_BILL_SAVED','LOCAL_CASH_CAPTURED'));
CREATE TABLE "LanEpochSeal" (
  "scopeId" UUID NOT NULL, "serverId" UUID NOT NULL, epoch BIGINT NOT NULL, checkpoint BIGINT NOT NULL,
  "journalSequence" BIGINT NOT NULL, "sealHash" CHAR(64) NOT NULL, "signedEvidence" JSONB NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("scopeId",epoch),
  FOREIGN KEY ("scopeId","serverId") REFERENCES "LanClinicScope"(id,"serverId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (COALESCE((epoch > 0 AND checkpoint >= 0 AND "journalSequence" >= 0 AND "sealHash" ~ '^[a-f0-9]{64}$'
    AND "signedEvidence" #>> '{payload,sealed,sealHash}' = "sealHash"
    AND "signedEvidence" #>> '{payload,sealed,scopeId}' = "scopeId"::text
    AND "signedEvidence" #>> '{payload,sealed,serverId}' = "serverId"::text
    AND "signedEvidence" #>> '{payload,sealed,epoch}' = epoch::text
    AND "signedEvidence" #>> '{payload,sealed,checkpoint}' = checkpoint::text
    AND "signedEvidence" #>> '{payload,sealed,journalSequence}' = "journalSequence"::text),false))
);
CREATE TRIGGER "LanEpochSeal_immutable" BEFORE UPDATE OR DELETE ON "LanEpochSeal"
  FOR EACH ROW EXECUTE FUNCTION "LanEvidence_immutable"();
COMMIT;

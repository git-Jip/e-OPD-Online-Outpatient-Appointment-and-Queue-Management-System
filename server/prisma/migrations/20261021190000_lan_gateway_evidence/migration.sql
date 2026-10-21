BEGIN;
CREATE TABLE "LanGatewayEvidence" (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "sourceKind" VARCHAR(30) NOT NULL CHECK ("sourceKind" IN ('WEBHOOK','OUTBOUND_REQUEST','OUTBOUND_RESULT')),
 "sourceId" CHAR(64) NOT NULL CHECK ("sourceId" ~ '^[a-f0-9]{64}$'), "contentHash" CHAR(64) NOT NULL CHECK ("contentHash" ~ '^[a-f0-9]{64}$'),
 "paymentId" UUID, "scopeIds" JSONB NOT NULL CHECK(jsonb_typeof("scopeIds")='array'), "encryptedPayload" BYTEA NOT NULL CHECK(octet_length("encryptedPayload")>28),
 "keyId" VARCHAR(100) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE("sourceKind","sourceId","contentHash")
);
CREATE INDEX "LanGatewayEvidence_sourceKind_sourceId_idx" ON "LanGatewayEvidence"("sourceKind","sourceId");
CREATE TABLE "LanGatewayApplication" (
 "evidenceId" UUID PRIMARY KEY REFERENCES "LanGatewayEvidence"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 state VARCHAR(20) NOT NULL DEFAULT 'RECEIVED' CHECK(state IN ('RECEIVED','REVIEW','APPLIED')), "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION "LanGatewayEvidence_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Gateway evidence cannot be overwritten or deleted'; END $$;
CREATE TRIGGER "LanGatewayEvidence_preserve" BEFORE UPDATE OR DELETE ON "LanGatewayEvidence" FOR EACH ROW EXECUTE FUNCTION "LanGatewayEvidence_preserve"();
CREATE FUNCTION "LanGatewayApplication_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW."evidenceId"<>OLD."evidenceId" OR (OLD.state='APPLIED' AND NEW.state<>'APPLIED') THEN
  RAISE EXCEPTION 'Applied gateway evidence cannot regress or be removed'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanGatewayApplication_preserve" BEFORE UPDATE OR DELETE ON "LanGatewayApplication" FOR EACH ROW EXECUTE FUNCTION "LanGatewayApplication_preserve"();
COMMIT;

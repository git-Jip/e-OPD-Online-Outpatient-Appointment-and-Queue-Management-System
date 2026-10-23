BEGIN;
CREATE TABLE "LocalPreparedSnapshot" (
 "grantId" UUID NOT NULL, "scopeId" UUID NOT NULL, epoch BIGINT NOT NULL,
 checkpoint BIGINT NOT NULL CHECK (checkpoint >= 0), manifest JSONB NOT NULL,
 "dataHash" CHAR(64) NOT NULL CHECK ("dataHash" ~ '^[a-f0-9]{64}$'),
 "encryptedPayload" BYTEA NOT NULL CHECK (octet_length("encryptedPayload") BETWEEN 29 AND 52428828),
 "keyId" VARCHAR(100) NOT NULL,
 PRIMARY KEY ("grantId", checkpoint),
 FOREIGN KEY ("scopeId", epoch) REFERENCES "LocalScope"(id,epoch) ON DELETE RESTRICT ON UPDATE RESTRICT,
 FOREIGN KEY ("grantId","scopeId",epoch) REFERENCES "LocalGrant"(id,"scopeId",epoch)
   ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE "LocalCloudCheckpoint" (
 id UUID PRIMARY KEY, "scopeId" UUID NOT NULL, epoch BIGINT NOT NULL,
 "intentId" UUID NOT NULL, "previousSequence" BIGINT NOT NULL CHECK ("previousSequence" >= 0),
 sequence BIGINT NOT NULL, committed BOOLEAN NOT NULL,
 "contentHash" CHAR(64) NOT NULL CHECK ("contentHash" ~ '^[a-f0-9]{64}$'), "signedEvidence" JSONB NOT NULL,
 UNIQUE ("scopeId",epoch,"intentId"),
 CHECK (sequence = "previousSequence" + CASE WHEN committed THEN 1 ELSE 0 END),
 FOREIGN KEY ("scopeId",epoch) REFERENCES "LocalScope"(id,epoch) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TRIGGER "LocalPreparedSnapshot_immutable" BEFORE UPDATE OR DELETE ON "LocalPreparedSnapshot"
 FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE TRIGGER "LocalCloudCheckpoint_immutable" BEFORE UPDATE OR DELETE ON "LocalCloudCheckpoint"
 FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
COMMIT;

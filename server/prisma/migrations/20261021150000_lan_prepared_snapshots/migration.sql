BEGIN;
CREATE TABLE "LanPreparedSnapshot" (
 "preparationId" UUID NOT NULL REFERENCES "LanPreparation"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 checkpoint BIGINT NOT NULL CHECK (checkpoint >= 0), manifest JSONB NOT NULL,
 "encryptedPayload" BYTEA NOT NULL CHECK (octet_length("encryptedPayload") BETWEEN 29 AND 52428828),
 "keyId" VARCHAR(100) NOT NULL,
 PRIMARY KEY ("preparationId", checkpoint)
);
CREATE TRIGGER "LanPreparedSnapshot_immutable" BEFORE UPDATE OR DELETE ON "LanPreparedSnapshot"
 FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_immutable"();
COMMIT;

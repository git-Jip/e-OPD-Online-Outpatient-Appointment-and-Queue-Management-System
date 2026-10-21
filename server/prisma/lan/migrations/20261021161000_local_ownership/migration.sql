BEGIN;
CREATE TABLE "LocalAuthority" (
 "scopeId" UUID NOT NULL, epoch BIGINT NOT NULL, "controlSequence" BIGINT NOT NULL DEFAULT 0 CHECK ("controlSequence">=0),
 "pendingIntentId" UUID, "coverageHash" CHAR(64), "armedEvidence" JSONB, "bootId" UUID,
 "desiredState" VARCHAR(30) NOT NULL DEFAULT 'PAUSED', "sealedSequence" BIGINT CHECK ("sealedSequence">=0),
 PRIMARY KEY ("scopeId",epoch),
 CHECK ("coverageHash" IS NULL OR "coverageHash" ~ '^[a-f0-9]{64}$'),
 FOREIGN KEY ("scopeId",epoch) REFERENCES "LocalScope"(id,epoch) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE "LocalBlockedIntent" (
 id UUID PRIMARY KEY, "scopeId" UUID NOT NULL, epoch BIGINT NOT NULL,
 "controlSequence" BIGINT NOT NULL CHECK ("controlSequence">0), checkpoint BIGINT NOT NULL CHECK (checkpoint>=0),
 "payloadHash" CHAR(64) NOT NULL CHECK ("payloadHash" ~ '^[a-f0-9]{64}$'), request JSONB NOT NULL, acknowledgment JSONB NOT NULL,
 "receivedAt" TIMESTAMPTZ(3) NOT NULL, UNIQUE ("scopeId",epoch,"controlSequence"),
 FOREIGN KEY ("scopeId",epoch) REFERENCES "LocalScope"(id,epoch) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TRIGGER "LocalBlockedIntent_immutable" BEFORE UPDATE OR DELETE ON "LocalBlockedIntent" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE FUNCTION "LocalAuthority_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Local ownership evidence cannot be deleted'; END IF;
 IF ROW(NEW."scopeId",NEW.epoch) IS DISTINCT FROM ROW(OLD."scopeId",OLD.epoch) OR NEW."controlSequence"<OLD."controlSequence"
   OR (OLD."sealedSequence" IS NOT NULL AND NEW."sealedSequence" IS DISTINCT FROM OLD."sealedSequence") THEN
   RAISE EXCEPTION 'Local ownership provenance cannot regress';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LocalAuthority_preserve" BEFORE UPDATE OR DELETE ON "LocalAuthority" FOR EACH ROW EXECUTE FUNCTION "LocalAuthority_preserve"();
COMMIT;

BEGIN;
CREATE TYPE "LanIntentState" AS ENUM ('RESERVED','ACKNOWLEDGED','COMMITTED','ABORTED');
CREATE TABLE "LanScopeFence" (
 "scopeId" UUID PRIMARY KEY, "serverId" UUID NOT NULL, epoch BIGINT NOT NULL CHECK (epoch>0),
 "controlSequence" BIGINT NOT NULL DEFAULT 0 CHECK ("controlSequence">=0),
 "protectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "coverageHash" CHAR(64), "desiredState" VARCHAR(30) NOT NULL DEFAULT 'CLOUD',
 UNIQUE ("scopeId","serverId"),
 CHECK ("coverageHash" IS NULL OR "coverageHash" ~ '^[a-f0-9]{64}$'),
 FOREIGN KEY ("scopeId","serverId") REFERENCES "LanClinicScope"(id,"serverId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE TABLE "LanWriteIntent" (
 id UUID PRIMARY KEY, "scopeId" UUID NOT NULL, "serverId" UUID NOT NULL, epoch BIGINT NOT NULL CHECK (epoch>0),
 "controlSequence" BIGINT NOT NULL CHECK ("controlSequence">0), checkpoint BIGINT NOT NULL CHECK (checkpoint>=0),
 "payloadHash" CHAR(64) NOT NULL CHECK ("payloadHash" ~ '^[a-f0-9]{64}$'),
 state "LanIntentState" NOT NULL DEFAULT 'RESERVED', "blockedAck" JSONB, "ownerXid" VARCHAR(30),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "terminalAt" TIMESTAMPTZ(3),
 UNIQUE ("scopeId",epoch,"controlSequence"),
 FOREIGN KEY ("scopeId","serverId") REFERENCES "LanClinicScope"(id,"serverId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CHECK ((state IN ('COMMITTED','ABORTED')) = ("terminalAt" IS NOT NULL)),
 CHECK (state NOT IN ('ACKNOWLEDGED','COMMITTED') OR ("blockedAck" IS NOT NULL AND jsonb_typeof("blockedAck")='object')),
 CHECK (state<>'COMMITTED' OR "ownerXid" IS NOT NULL)
);
CREATE UNIQUE INDEX "LanIntent_one_active_scope" ON "LanWriteIntent"("scopeId") WHERE state IN ('RESERVED','ACKNOWLEDGED');
CREATE FUNCTION "LanFence_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'LAN protection cannot be removed by disabling a feature'; END IF;
 IF TG_OP='UPDATE' AND (ROW(NEW."scopeId",NEW."serverId",NEW."protectedAt") IS DISTINCT FROM ROW(OLD."scopeId",OLD."serverId",OLD."protectedAt")
   OR NEW.epoch<OLD.epoch OR NEW."controlSequence"<OLD."controlSequence" OR (OLD."coverageHash" IS NOT NULL AND NEW."coverageHash" IS DISTINCT FROM OLD."coverageHash")) THEN
   RAISE EXCEPTION 'LAN fence provenance cannot regress';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanFence_preserve" BEFORE UPDATE OR DELETE ON "LanScopeFence" FOR EACH ROW EXECUTE FUNCTION "LanFence_preserve"();
CREATE FUNCTION "LanIntent_allocate"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target "LanClinicScope"; fence "LanScopeFence";
BEGIN
 SELECT * INTO target FROM "LanClinicScope" WHERE id=NEW."scopeId" FOR UPDATE;
 SELECT * INTO fence FROM "LanScopeFence" WHERE "scopeId"=NEW."scopeId" FOR UPDATE;
 IF target.id IS NULL OR fence."scopeId" IS NULL OR target."serverId"<>NEW."serverId" OR target.epoch<>NEW.epoch
   OR fence.epoch<>NEW.epoch OR target.state<>'CLOUD' OR NEW.state<>'RESERVED' OR NEW."blockedAck" IS NOT NULL OR NEW."ownerXid" IS NOT NULL
   OR NEW.checkpoint<>target.checkpoint OR NEW."controlSequence"<>fence."controlSequence"+1 THEN
   RAISE EXCEPTION 'LAN intent must reserve the current fenced scope';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanIntent_allocate" BEFORE INSERT ON "LanWriteIntent" FOR EACH ROW EXECUTE FUNCTION "LanIntent_allocate"();
CREATE FUNCTION "LanIntent_advance"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN UPDATE "LanScopeFence" SET "controlSequence"=NEW."controlSequence" WHERE "scopeId"=NEW."scopeId"; RETURN NEW; END $$;
CREATE TRIGGER "LanIntent_advance" AFTER INSERT ON "LanWriteIntent" FOR EACH ROW EXECUTE FUNCTION "LanIntent_advance"();
CREATE FUNCTION "LanIntent_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'LAN intent evidence cannot be deleted'; END IF;
 IF (to_jsonb(NEW)-ARRAY['state','blockedAck','ownerXid','terminalAt']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','blockedAck','ownerXid','terminalAt'])
   OR (OLD.state IN ('COMMITTED','ABORTED') AND NEW IS DISTINCT FROM OLD)
   OR (OLD.state='ACKNOWLEDGED' AND NEW.state='RESERVED')
   OR (OLD.state='RESERVED' AND NEW.state='COMMITTED')
   OR (OLD."blockedAck" IS NOT NULL AND NEW."blockedAck" IS DISTINCT FROM OLD."blockedAck")
   OR (OLD."ownerXid" IS NOT NULL AND NEW."ownerXid" IS DISTINCT FROM OLD."ownerXid")
   OR (NEW."ownerXid" IS NOT NULL AND NEW."ownerXid"<>pg_current_xact_id()::text AND NEW."ownerXid" IS DISTINCT FROM OLD."ownerXid") THEN
   RAISE EXCEPTION 'LAN intent identity and terminal provenance are immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanIntent_preserve" BEFORE UPDATE OR DELETE ON "LanWriteIntent" FOR EACH ROW EXECUTE FUNCTION "LanIntent_preserve"();
CREATE FUNCTION "LanIntent_terminal"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_intent "LanWriteIntent";
BEGIN
 SELECT * INTO current_intent FROM "LanWriteIntent" WHERE id=NEW.id;
 IF (current_intent."ownerXid" IS NOT NULL OR current_intent.state IN ('COMMITTED','ABORTED')) AND NOT EXISTS (
   SELECT 1 FROM "LanCloudCheckpoint" c WHERE c."scopeId"=current_intent."scopeId" AND c.epoch=current_intent.epoch AND c."intentId"=current_intent.id
   AND c."previousSequence"=current_intent.checkpoint AND c."payloadHash"=current_intent."payloadHash"
   AND c.committed=(current_intent.state='COMMITTED') AND current_intent.state IN ('COMMITTED','ABORTED')) THEN
   RAISE EXCEPTION 'An owning transaction must commit its exact terminal checkpoint';
 END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER "LanIntent_terminal" AFTER INSERT OR UPDATE ON "LanWriteIntent" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "LanIntent_terminal"();
CREATE FUNCTION "LanCheckpoint_admitted"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE intent "LanWriteIntent";
BEGIN
 IF EXISTS (SELECT 1 FROM "LanScopeFence" WHERE "scopeId"=NEW."scopeId") THEN
   SELECT * INTO intent FROM "LanWriteIntent" WHERE id=NEW."intentId" AND "scopeId"=NEW."scopeId" AND epoch=NEW.epoch FOR UPDATE;
   IF intent.id IS NULL OR intent."serverId"<>NEW."serverId" OR intent.checkpoint<>NEW."previousSequence" OR intent."payloadHash"<>NEW."payloadHash"
     OR intent.state NOT IN ('RESERVED','ACKNOWLEDGED')
     OR (NEW.committed AND (intent.state<>'ACKNOWLEDGED' OR intent."ownerXid" IS DISTINCT FROM pg_current_xact_id()::text)) THEN
     RAISE EXCEPTION 'A protected checkpoint requires its exact admitted transaction';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanCheckpoint_admitted" BEFORE INSERT ON "LanCloudCheckpoint" FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_admitted"();
CREATE FUNCTION "LanCheckpoint_terminal_intent"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM "LanScopeFence" WHERE "scopeId"=NEW."scopeId") AND NOT EXISTS (
   SELECT 1 FROM "LanWriteIntent" i WHERE i.id=NEW."intentId" AND i."scopeId"=NEW."scopeId" AND i."serverId"=NEW."serverId"
   AND i.epoch=NEW.epoch AND i.checkpoint=NEW."previousSequence" AND i."payloadHash"=NEW."payloadHash"
   AND i.state=CASE WHEN NEW.committed THEN 'COMMITTED'::"LanIntentState" ELSE 'ABORTED'::"LanIntentState" END) THEN
   RAISE EXCEPTION 'A protected checkpoint must consume its exact terminal intent atomically';
 END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER "LanCheckpoint_terminal_intent" AFTER INSERT ON "LanCloudCheckpoint" DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_terminal_intent"();
COMMIT;

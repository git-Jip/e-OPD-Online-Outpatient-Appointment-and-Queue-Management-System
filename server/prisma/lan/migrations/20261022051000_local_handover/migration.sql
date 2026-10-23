BEGIN;
CREATE TABLE "LocalHandover" (
 id uuid PRIMARY KEY, "scopeId" uuid NOT NULL, epoch bigint NOT NULL, "newEpoch" bigint NOT NULL CHECK("newEpoch"=epoch+1),
 "recordHash" char(64) NOT NULL, "signedOffer" jsonb NOT NULL, "validatedAt" timestamptz(3) NOT NULL, "cloudReceipt" jsonb, completed boolean NOT NULL DEFAULT false,
 CHECK(completed=("cloudReceipt" IS NOT NULL)),
 UNIQUE("scopeId",epoch), UNIQUE("scopeId","newEpoch"),
 FOREIGN KEY("scopeId",epoch) REFERENCES "LocalScope"(id,epoch) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE FUNCTION "LocalHandover_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['cloudReceipt','completed']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['cloudReceipt','completed']) OR OLD."cloudReceipt" IS NOT NULL OR NEW."cloudReceipt" IS NULL)
 THEN RAISE EXCEPTION 'Durable local handover evidence cannot change'; END IF;
 IF TG_OP='UPDATE' AND NOT COALESCE(NEW."cloudReceipt" #> '{payload}' @> jsonb_build_object('kind','HANDOVER_COMMITTED','recordHash',NEW."recordHash",'scopeId',NEW."scopeId"::text,'epoch',NEW.epoch::text),false)
 THEN RAISE EXCEPTION 'Committed cloud handover evidence required'; END IF;
 IF TG_OP='INSERT' AND (NEW."cloudReceipt" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "LocalScope" s JOIN "LocalAuthority" a ON a."scopeId"=s.id AND a.epoch=s.epoch
  WHERE s.id=NEW."scopeId" AND s.epoch=NEW.epoch AND s.state='SEALED' AND a."sealedSequence"=s."journalSequence")
  OR NOT COALESCE(NEW."signedOffer" #> '{payload,record}' @> jsonb_build_object('id',NEW.id::text,'scopeId',NEW."scopeId"::text,'epoch',NEW.epoch::text,'newEpoch',NEW."newEpoch"::text),false))
 THEN RAISE EXCEPTION 'Local handover requires its retained sealed epoch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LocalHandover_guard" BEFORE INSERT OR UPDATE OR DELETE ON "LocalHandover" FOR EACH ROW EXECUTE FUNCTION "LocalHandover_guard"();
CREATE FUNCTION "LocalHandover_fence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.state='SEALED' AND NEW.state<>'SEALED' THEN RAISE EXCEPTION 'A sealed epoch cannot reopen'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LocalHandover_fence" BEFORE UPDATE ON "LocalScope" FOR EACH ROW EXECUTE FUNCTION "LocalHandover_fence"();
COMMIT;

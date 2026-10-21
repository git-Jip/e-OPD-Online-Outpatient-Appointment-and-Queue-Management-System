BEGIN;
CREATE OR REPLACE FUNCTION "LanWork_progress"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE reviewed_retry boolean;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'LAN work evidence cannot be deleted'; END IF;
 reviewed_retry = NEW.state='RECEIVED' AND OLD.state IN ('REVIEW','WAITING') AND EXISTS(
  SELECT 1 FROM "LanReviewOutcome" r WHERE r."receiptId"=OLD."receiptId" AND r."decisionCode"='RETRY_UNCHANGED_CAPTURE'
   AND r.xmin=pg_current_xact_id()::xid);
 IF NEW."receiptId"<>OLD."receiptId" OR NEW.attempts<OLD.attempts OR NEW."updatedAt"<OLD."updatedAt"
  OR (OLD.state IN ('APPLIED','RESOLVED') AND NEW IS DISTINCT FROM OLD)
  OR (OLD.state='REVIEW' AND NEW.state IN ('RECEIVED','WAITING') AND NOT reviewed_retry)
  OR (OLD.state='WAITING' AND NEW.state='RECEIVED' AND NOT reviewed_retry)
 THEN RAISE EXCEPTION 'LAN application progress cannot regress'; END IF;
 RETURN NEW;
END $$;
CREATE TABLE "LanHandover" (
 id uuid PRIMARY KEY, "scopeId" uuid NOT NULL, "serverId" uuid NOT NULL, epoch bigint NOT NULL,
 "newEpoch" bigint NOT NULL CHECK("newEpoch"=epoch+1), checkpoint bigint NOT NULL CHECK(checkpoint>0), "finalSequence" bigint NOT NULL CHECK("finalSequence">=0),
 "sealHash" char(64) NOT NULL, "outcomeHash" char(64) NOT NULL, record jsonb NOT NULL, "acceptedProof" jsonb, "acceptedXid" varchar(30),
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(), "acceptedAt" timestamptz(3), UNIQUE("scopeId",epoch),
 FOREIGN KEY("scopeId","serverId") REFERENCES "LanClinicScope"(id,"serverId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE FUNCTION "LanHandover_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s public."LanClinicScope";
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Handover evidence cannot be deleted'; END IF;
 SELECT * INTO s FROM public."LanClinicScope" WHERE id=NEW."scopeId" FOR UPDATE;
 IF TG_OP='INSERT' THEN
  IF s.state<>'RECONCILING' OR s.epoch<>NEW.epoch OR s."serverId"<>NEW."serverId" OR s.checkpoint+1<>NEW.checkpoint
   OR NEW."acceptedAt" IS NOT NULL OR NEW."acceptedProof" IS NOT NULL OR NEW."acceptedXid" IS NOT NULL
   OR NOT EXISTS(SELECT 1 FROM public."LanEpochSeal" e WHERE e."scopeId"=s.id AND e.epoch=s.epoch AND e."sealHash"=NEW."sealHash"
    AND e."journalSequence"=NEW."finalSequence" AND e.checkpoint=s.checkpoint)
   OR NEW."finalSequence"<>(SELECT count(*) FROM public."LanOperationReceipt" r WHERE r."scopeId"=s.id AND r.epoch=s.epoch)
   OR EXISTS(SELECT 1 FROM public."LanOperationReceipt" r LEFT JOIN public."LanApplicationWork" w ON w."receiptId"=r.id
    WHERE r."scopeId"=s.id AND r.epoch=s.epoch AND (w.state IS NULL OR w.state NOT IN ('APPLIED','RESOLVED')))
   OR NOT COALESCE(NEW.record @> jsonb_build_object('id',NEW.id::text,'scopeId',s.id::text,'serverId',s."serverId"::text,'epoch',NEW.epoch::text,
    'newEpoch',NEW."newEpoch"::text,'checkpoint',NEW.checkpoint::text,'sealHash',NEW."sealHash",'finalSequence',NEW."finalSequence"::text,'outcomeHash',NEW."outcomeHash"),false)
  THEN RAISE EXCEPTION 'Complete sealed handover outcomes required'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['acceptedProof','acceptedAt','acceptedXid']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['acceptedProof','acceptedAt','acceptedXid'])
   OR OLD."acceptedAt" IS NOT NULL OR NEW."acceptedAt" IS NULL OR NEW."acceptedProof" IS NULL OR NEW."acceptedXid" IS NOT NULL
   OR s.state<>'HANDOVER' OR s.epoch<>NEW.epoch
   OR NOT COALESCE(NEW."acceptedProof"->'payload' @> jsonb_build_object('kind','HANDOVER_ACCEPT','handoverId',NEW.id::text,'scopeId',s.id::text,
    'serverId',s."serverId"::text,'epoch',NEW.epoch::text,'sealHash',NEW."sealHash",'finalSequence',NEW."finalSequence"::text),false)
  THEN RAISE EXCEPTION 'Fresh exact handover acceptance required'; END IF;
  NEW."acceptedXid"=pg_current_xact_id()::text;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION "LanHandover_complete"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW."acceptedAt" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public."LanClinicScope" s JOIN public."LanScopeFence" f ON f."scopeId"=s.id
  WHERE s.id=NEW."scopeId" AND s.epoch=NEW."newEpoch" AND s.checkpoint=NEW.checkpoint AND s.state='CLOUD' AND f.epoch=s.epoch AND f."desiredState"='CLOUD')
 THEN RAISE EXCEPTION 'Handover acceptance and ownership must commit together'; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION "LanHandover_epoch"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF (TG_TABLE_NAME='LanClinicScope' AND (NEW.epoch<>OLD.epoch OR to_jsonb(OLD)->>'state'='HANDOVER' AND to_jsonb(NEW)->>'state'='CLOUD')) OR
    (TG_TABLE_NAME='LanScopeFence' AND NEW.epoch<>OLD.epoch) THEN
  IF NOT EXISTS(SELECT 1 FROM public."LanHandover" h WHERE h."scopeId"=CASE WHEN TG_TABLE_NAME='LanClinicScope' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(NEW)->>'scopeId')::uuid END
   AND h.epoch=OLD.epoch AND h."newEpoch"=NEW.epoch AND h."acceptedXid"=pg_current_xact_id()::text AND h."acceptedAt" IS NOT NULL)
  THEN RAISE EXCEPTION 'Ownership epoch requires durable appliance acceptance'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanHandover_guard" BEFORE INSERT OR UPDATE OR DELETE ON "LanHandover" FOR EACH ROW EXECUTE FUNCTION "LanHandover_guard"();
CREATE CONSTRAINT TRIGGER "LanHandover_complete" AFTER INSERT OR UPDATE ON "LanHandover" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "LanHandover_complete"();
CREATE TRIGGER "LanHandover_epoch" BEFORE UPDATE ON "LanClinicScope" FOR EACH ROW EXECUTE FUNCTION "LanHandover_epoch"();
CREATE TRIGGER "LanHandover_epoch" BEFORE UPDATE ON "LanScopeFence" FOR EACH ROW EXECUTE FUNCTION "LanHandover_epoch"();
CREATE TRIGGER "LanFence_statement" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "LanHandover" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
CREATE TRIGGER "LanFence_no_truncate" BEFORE TRUNCATE ON "LanHandover" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_no_truncate"();
CREATE TABLE "LanProviderResolution" (
 id uuid PRIMARY KEY, "evidenceId" uuid NOT NULL UNIQUE REFERENCES "LanGatewayEvidence"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorUserId" uuid NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "checkoutId" uuid NOT NULL REFERENCES "PaymentCheckoutSession"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "evidenceHash" char(64) NOT NULL, reason varchar(500) NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE FUNCTION "LanProviderResolution_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Provider resolution provenance is immutable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "LanGatewayEvidence" e JOIN "PaymentCheckoutSession" c ON c.id=NEW."checkoutId" AND c."paymentId"=e."paymentId"
  WHERE e.id=NEW."evidenceId" AND c."reconciliationStatus"='REVIEWED' AND c."reviewedAt" IS NOT NULL AND c."reviewedById" IS NOT NULL)
 THEN RAISE EXCEPTION 'An existing attributable checkout review is required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanProviderResolution_guard" BEFORE INSERT OR UPDATE OR DELETE ON "LanProviderResolution" FOR EACH ROW EXECUTE FUNCTION "LanProviderResolution_guard"();
CREATE TRIGGER "LanFence_statement" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "LanProviderResolution" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
CREATE TRIGGER "LanFence_no_truncate" BEFORE TRUNCATE ON "LanProviderResolution" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_no_truncate"();
COMMIT;

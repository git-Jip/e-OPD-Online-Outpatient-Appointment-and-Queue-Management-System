BEGIN;
CREATE TABLE "LanReconciliationWrite" (
 "receiptId" uuid NOT NULL REFERENCES "LanOperationReceipt"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "tableName" varchar(40) NOT NULL CHECK ("tableName" IN ('Appointment','QueueSession','QueueEntry','PriorityRequest')),
 "entityId" uuid NOT NULL, "beforeHash" char(64), "afterHash" char(64) NOT NULL,
 "ownerXid" varchar(30) NOT NULL DEFAULT pg_current_xact_id()::text,
 "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY ("receiptId","tableName","entityId"),
 CHECK (("beforeHash" IS NULL OR "beforeHash" ~ '^[a-f0-9]{64}$') AND "afterHash" ~ '^[a-f0-9]{64}$')
);
CREATE INDEX "LanReconciliationWrite_tableName_entityId_createdAt_idx" ON "LanReconciliationWrite"("tableName","entityId","createdAt");
CREATE FUNCTION "LanReconciliation_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE r public."LanOperationReceipt"; s public."LanClinicScope"; sealed bigint;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Reconciliation provenance is immutable'; END IF;
 SELECT * INTO r FROM public."LanOperationReceipt" WHERE id=NEW."receiptId";
 SELECT * INTO s FROM public."LanClinicScope" WHERE id=r."scopeId" FOR UPDATE;
 IF NEW."ownerXid"<>pg_current_xact_id()::text OR s.state<>'RECONCILING' OR s.epoch<>r.epoch OR s."serverId"<>r."serverId"
  OR NOT EXISTS(SELECT 1 FROM public."LanScopeFence" f WHERE f."scopeId"=s.id AND f.epoch=s.epoch AND f."desiredState"='RECONCILING')
  OR NOT EXISTS(SELECT 1 FROM public."LanServer" server WHERE server.id=s."serverId" AND server."revokedAt" IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public."LanApplicationWork" w WHERE w."receiptId"=r.id AND w.state IN ('RECEIVED','WAITING'))
  OR NOT EXISTS(SELECT 1 FROM public."LanPreparation" p JOIN public."LanPreparedSnapshot" snap ON snap."preparationId"=p.id
    AND snap.checkpoint=s.checkpoint WHERE p.id=r."preparationId" AND p."revokedAt" IS NULL)
  OR NOT COALESCE((r.kind='LOCAL_QUEUE_COMMAND' OR r.kind='LOCAL_DIAGNOSIS_SAVED' AND NEW."tableName"='Appointment'
    OR r.kind='LOCAL_VISIT_COMPLETED' AND NEW."tableName" IN ('Appointment','QueueSession','QueueEntry')),false)
 THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: sealed reconciliation admission required'; END IF;
 SELECT "journalSequence" INTO sealed FROM public."LanEpochSeal" WHERE "scopeId"=s.id AND epoch=s.epoch
  AND "serverId"=s."serverId" AND checkpoint=s.checkpoint;
 IF sealed IS NULL OR sealed<>(SELECT count(*) FROM public."LanOperationReceipt" WHERE "scopeId"=s.id AND epoch=s.epoch)
  OR sealed<>(SELECT max(sequence) FROM public."LanOperationReceipt" WHERE "scopeId"=s.id AND epoch=s.epoch)
 THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: complete sealed upload required'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION "LanReconciliation_complete"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actual text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."LanApplicationWork" WHERE "receiptId"=NEW."receiptId" AND state='APPLIED')
  OR NOT EXISTS(SELECT 1 FROM public."LanApplicationMapping" WHERE "receiptId"=NEW."receiptId"
    AND "entityType"=NEW."tableName" AND "canonicalId"=NEW."entityId")
 THEN RAISE EXCEPTION 'Reconciliation changes require atomic application and mapping'; END IF;
 EXECUTE format('SELECT encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') FROM public.%I t WHERE id=$1',NEW."tableName") INTO actual USING NEW."entityId";
 IF actual IS DISTINCT FROM NEW."afterHash" THEN RAISE EXCEPTION 'Reconciliation row does not match retained admission'; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER "LanReconciliation_guard" BEFORE INSERT OR UPDATE OR DELETE ON "LanReconciliationWrite" FOR EACH ROW EXECUTE FUNCTION "LanReconciliation_guard"();
CREATE CONSTRAINT TRIGGER "LanReconciliation_complete" AFTER INSERT ON "LanReconciliationWrite" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "LanReconciliation_complete"();
CREATE TRIGGER "LanFence_statement" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "LanReconciliationWrite" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
CREATE TRIGGER "LanFence_no_truncate" BEFORE TRUNCATE ON "LanReconciliationWrite" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_no_truncate"();

CREATE OR REPLACE FUNCTION "LanFence_row"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE affected uuid[]; allowed jsonb; scope_id uuid; target public."LanClinicScope"; intent_id uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."LanScopeFence") THEN RETURN COALESCE(NEW,OLD); END IF;
 IF TG_OP='UPDATE' AND (
  NEW IS NOT DISTINCT FROM OLD
  OR (TG_TABLE_NAME='User' AND (to_jsonb(NEW)-ARRAY['lastLoginAt','updatedAt'])=(to_jsonb(OLD)-ARRAY['lastLoginAt','updatedAt']))
  OR (TG_TABLE_NAME='UserMfaFactor' AND (to_jsonb(NEW)-ARRAY['lastAcceptedStep','updatedAt'])=(to_jsonb(OLD)-ARRAY['lastAcceptedStep','updatedAt']))
  OR (TG_TABLE_NAME='UserMfaSession' AND (to_jsonb(NEW)-ARRAY['verifiedAt','stepUpAt','expiresAt'])=(to_jsonb(OLD)-ARRAY['verifiedAt','stepUpAt','expiresAt']))
 ) THEN RETURN NEW; END IF;
 SELECT array_agg(DISTINCT id ORDER BY id) INTO affected FROM (
   SELECT id FROM public."LanAffectedScopes"(TG_TABLE_NAME,to_jsonb(OLD)) WHERE TG_OP<>'INSERT'
   UNION SELECT id FROM public."LanAffectedScopes"(TG_TABLE_NAME,to_jsonb(NEW)) WHERE TG_OP<>'DELETE') scopes;
 IF affected IS NULL THEN RETURN COALESCE(NEW,OLD); END IF;
 -- Admission is for one exact row, receipt and transaction in sealed recovery.
 IF TG_OP IN ('INSERT','UPDATE') AND cardinality(affected)=1 AND EXISTS (
  SELECT 1 FROM public."LanReconciliationWrite" w JOIN public."LanOperationReceipt" r ON r.id=w."receiptId"
  JOIN public."LanClinicScope" s ON s.id=r."scopeId" JOIN public."LanScopeFence" f ON f."scopeId"=s.id
  JOIN public."LanServer" server ON server.id=s."serverId"
  WHERE w."tableName"=TG_TABLE_NAME AND w."entityId"::text=to_jsonb(NEW)->>'id'
   AND w."ownerXid"=pg_current_xact_id()::text AND r."scopeId"=affected[1] AND r.epoch=s.epoch AND r."serverId"=s."serverId"
   AND s.state='RECONCILING' AND f.epoch=s.epoch AND f."desiredState"='RECONCILING' AND server."revokedAt" IS NULL
   AND w."beforeHash" IS NOT DISTINCT FROM CASE WHEN TG_OP='INSERT' THEN NULL ELSE encode(sha256(convert_to(to_jsonb(OLD)::text,'UTF8')),'hex') END
   AND w."afterHash"=encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex')
 ) THEN RETURN NEW; END IF;
 BEGIN
  allowed=COALESCE(NULLIF(current_setting('eopd.lan_intents',true),''),'[]')::jsonb;
  IF jsonb_typeof(allowed)<>'array' THEN RAISE EXCEPTION 'Invalid admission'; END IF;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: invalid transaction admission'; END;
 -- Check the complete affected set before taking further scope locks.
 FOREACH scope_id IN ARRAY affected LOOP
  IF NOT EXISTS(SELECT 1 FROM public."LanWriteIntent" i WHERE i."scopeId"=scope_id AND i.id::text IN (SELECT jsonb_array_elements_text(allowed))
    AND i.state='ACKNOWLEDGED' AND i."ownerXid"=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: exact admitted transaction required'; END IF;
 END LOOP;
 FOREACH scope_id IN ARRAY affected LOOP
  SELECT * INTO target FROM public."LanClinicScope" WHERE id=scope_id FOR UPDATE;
  SELECT i.id INTO intent_id FROM public."LanWriteIntent" i JOIN public."LanScopeFence" f ON f."scopeId"=i."scopeId"
    JOIN public."LanServer" server ON server.id=i."serverId" WHERE i."scopeId"=scope_id AND i.id::text IN (SELECT jsonb_array_elements_text(allowed))
    AND i.epoch=target.epoch AND f.epoch=target.epoch AND i.checkpoint=target.checkpoint AND i."serverId"=target."serverId"
    AND server."revokedAt" IS NULL AND target.state='CLOUD' AND i.state='ACKNOWLEDGED' AND i."ownerXid"=pg_current_xact_id()::text FOR UPDATE OF i;
  IF intent_id IS NULL THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: ownership changed'; END IF;
  UPDATE public."LanWriteIntent" SET "hasDomainWrites"=true WHERE id=intent_id;
 END LOOP;
 RETURN COALESCE(NEW,OLD);
END $$;
COMMIT;

BEGIN;
ALTER TABLE "LanProviderResolution" ADD COLUMN "beforeHash" char(64), ADD COLUMN "afterHash" char(64), ADD COLUMN "ownerXid" varchar(30);
ALTER TABLE "LanProviderResolution" ADD CHECK (
 ("beforeHash" IS NULL AND "afterHash" IS NULL AND "ownerXid" IS NULL) OR
 ("beforeHash" IS NOT NULL AND "afterHash" IS NOT NULL AND "beforeHash" ~ '^[a-f0-9]{64}$' AND "afterHash" ~ '^[a-f0-9]{64}$' AND "ownerXid" IS NOT NULL));

CREATE OR REPLACE FUNCTION "LanProviderResolution_guard"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE c public."PaymentCheckoutSession"; e public."LanGatewayEvidence"; s public."LanClinicScope"; expected text;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Provider resolution provenance is immutable'; END IF;
 SELECT * INTO e FROM public."LanGatewayEvidence" WHERE id=NEW."evidenceId";
 SELECT * INTO c FROM public."PaymentCheckoutSession" WHERE id=NEW."checkoutId" FOR UPDATE;
 IF e.id IS NULL OR c.id IS NULL OR c."paymentId" IS DISTINCT FROM e."paymentId" THEN RAISE EXCEPTION 'Exact provider checkout binding required'; END IF;
 IF NEW."beforeHash" IS NULL THEN
  IF NEW."afterHash" IS NOT NULL OR NEW."ownerXid" IS NOT NULL OR c."reconciliationStatus" IS DISTINCT FROM 'REVIEWED'
   OR c."reviewedAt" IS NULL OR c."reviewedById" IS NULL THEN RAISE EXCEPTION 'An existing attributable checkout review is required'; END IF;
  RETURN NEW;
 END IF;
 SELECT scope.* INTO s FROM public."LanClinicScope" scope JOIN public."LanScopeFence" f ON f."scopeId"=scope.id
  JOIN public."LanServer" server ON server.id=scope."serverId"
  JOIN public."Payment" p ON p.id=c."paymentId" JOIN public."Appointment" a ON a.id=p."appointmentId"
  WHERE scope."doctorId"=a."doctorId" AND scope."clinicDate"=a."appointmentDate"
   AND e."scopeIds"=jsonb_build_array(scope.id::text) AND scope.state IN ('RECONCILING','HANDOVER')
   AND f.epoch=scope.epoch AND f."desiredState"=scope.state::text AND server."revokedAt" IS NULL FOR UPDATE OF scope;
 IF s.id IS NULL OR NEW."ownerXid" IS NOT NULL OR NEW."afterHash" IS NULL OR e."sourceKind"<>'WEBHOOK'
  OR (SELECT count(*) FROM public."LanGatewayEvidence" WHERE "sourceKind"=e."sourceKind" AND "sourceId"=e."sourceId")<>1
  OR c."reconciliationStatus" IS DISTINCT FROM 'PENDING' OR c.lifecycle<>'PAID_EXCEPTION'
  OR c."reconciliationReason" IS NULL OR c."reconciliationReason"='CHECKOUT_OUTCOME_UNCERTAIN'
  OR c."gatewaySessionId" IS NULL OR c."gatewayPaymentId" IS NULL OR c."paidAmountCentavos" IS NULL OR c."paidAmountCentavos"<=0 OR c."paidCurrency" IS DISTINCT FROM 'PHP'
  OR c."reviewedAt" IS NOT NULL OR c."reviewedById" IS NOT NULL
  OR NOT EXISTS(SELECT 1 FROM public."User" u JOIN public."Role" r ON r.id=u."roleId" JOIN public."DoctorSecretaryProfile" d ON d."userId"=u.id
   WHERE u.id=NEW."actorUserId" AND u.status='ACTIVE' AND u."deletedAt" IS NULL AND r.code='DOCTOR_SECRETARY' AND r."isActive" AND d."isActive" AND d."assignedDoctorId"=s."doctorId")
  OR NOT EXISTS(SELECT 1 FROM public."LanEpochSeal" seal WHERE seal."scopeId"=s.id AND seal.epoch=s.epoch AND seal.checkpoint=s.checkpoint
   AND seal."journalSequence"=(SELECT count(*) FROM public."LanOperationReceipt" receipt WHERE receipt."scopeId"=s.id AND receipt.epoch=s.epoch))
  OR NEW."beforeHash"<>encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex')
 THEN RAISE EXCEPTION 'Exact sealed provider review admission required'; END IF;
 SELECT encode(sha256(convert_to(to_jsonb(jsonb_populate_record(NULL::public."PaymentCheckoutSession",to_jsonb(c)||jsonb_build_object(
  'reconciliationStatus','REVIEWED','reviewNote',NEW.reason,'reviewedById',NEW."actorUserId",'reviewedAt',NEW."createdAt",'updatedAt',NEW."createdAt")))::text,'UTF8')),'hex') INTO expected;
 IF NEW."afterHash"<>expected THEN RAISE EXCEPTION 'Provider review may change only checkout review metadata'; END IF;
 NEW."ownerXid"=pg_current_xact_id()::text;
 RETURN NEW;
END $$;

CREATE FUNCTION "LanProviderResolution_complete"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE actual text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."LanGatewayApplication" a WHERE a."evidenceId"=NEW."evidenceId" AND a.state='APPLIED')
 THEN RAISE EXCEPTION 'Provider review and evidence outcome must commit together'; END IF;
 IF NEW."afterHash" IS NOT NULL THEN
  SELECT encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex') INTO actual FROM public."PaymentCheckoutSession" c WHERE c.id=NEW."checkoutId";
  IF actual IS DISTINCT FROM NEW."afterHash" THEN RAISE EXCEPTION 'Provider checkout review must commit exactly with its resolution'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "LanProviderResolution_complete" AFTER INSERT ON "LanProviderResolution" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "LanProviderResolution_complete"();

CREATE OR REPLACE FUNCTION "LanFence_row"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE affected uuid[]; allowed jsonb; scope_id uuid; target public."LanClinicScope"; intent_id uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."LanScopeFence") THEN RETURN COALESCE(NEW,OLD); END IF;
 IF TG_OP='UPDATE' AND (
  NEW IS NOT DISTINCT FROM OLD
  OR (TG_TABLE_NAME='User' AND (to_jsonb(NEW)-ARRAY['lastLoginAt','updatedAt'])=(to_jsonb(OLD)-ARRAY['lastLoginAt','updatedAt']))
  OR (TG_TABLE_NAME='UserMfaFactor' AND (to_jsonb(NEW)-ARRAY['lastAcceptedStep','updatedAt'])=(to_jsonb(OLD)-ARRAY['lastAcceptedStep','updatedAt']))
  OR (TG_TABLE_NAME='UserMfaSession' AND (to_jsonb(NEW)-ARRAY['verifiedAt','stepUpAt','expiresAt'])=(to_jsonb(OLD)-ARRAY['verifiedAt','stepUpAt','expiresAt']))
 ) THEN RETURN COALESCE(NEW,OLD); END IF;
 SELECT array_agg(DISTINCT id ORDER BY id) INTO affected FROM (
   SELECT id FROM public."LanAffectedScopes"(TG_TABLE_NAME,to_jsonb(OLD)) WHERE TG_OP<>'INSERT'
   UNION SELECT id FROM public."LanAffectedScopes"(TG_TABLE_NAME,to_jsonb(NEW)) WHERE TG_OP<>'DELETE') scopes;
 IF affected IS NULL THEN RETURN COALESCE(NEW,OLD); END IF;
 -- A provider decision admits only the exact checkout review metadata row.
 IF TG_TABLE_NAME='PaymentCheckoutSession' AND TG_OP='UPDATE' AND cardinality(affected)=1 AND EXISTS(
  SELECT 1 FROM public."LanProviderResolution" resolution JOIN public."LanGatewayEvidence" e ON e.id=resolution."evidenceId"
   JOIN public."LanClinicScope" s ON s.id=affected[1] JOIN public."LanScopeFence" f ON f."scopeId"=s.id
   JOIN public."LanServer" server ON server.id=s."serverId"
  WHERE resolution."checkoutId"::text=to_jsonb(NEW)->>'id' AND resolution."ownerXid"=pg_current_xact_id()::text
   AND e."scopeIds"=jsonb_build_array(s.id::text) AND e."paymentId"::text=to_jsonb(NEW)->>'paymentId' AND e."sourceKind"='WEBHOOK'
   AND s.state IN ('RECONCILING','HANDOVER') AND f.epoch=s.epoch AND f."desiredState"=s.state::text AND server."revokedAt" IS NULL
   AND resolution."beforeHash"=encode(sha256(convert_to(to_jsonb(OLD)::text,'UTF8')),'hex')
   AND resolution."afterHash"=encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex')
 ) THEN RETURN NEW; END IF;
 -- Admission is for one exact row, receipt and transaction in sealed recovery.
 IF TG_OP IN ('INSERT','UPDATE','DELETE') AND cardinality(affected)=1 AND EXISTS (
  SELECT 1 FROM public."LanReconciliationWrite" w JOIN public."LanOperationReceipt" r ON r.id=w."receiptId"
  JOIN public."LanClinicScope" s ON s.id=r."scopeId" JOIN public."LanScopeFence" f ON f."scopeId"=s.id
  JOIN public."LanServer" server ON server.id=s."serverId"
  WHERE w."tableName"=TG_TABLE_NAME AND w."entityId"::text=COALESCE(to_jsonb(NEW),to_jsonb(OLD))->>'id'
   AND (w."parentId" IS NULL OR w."parentId"::text=COALESCE(to_jsonb(NEW),to_jsonb(OLD))->>'paymentId')
   AND w."ownerXid"=pg_current_xact_id()::text AND r."scopeId"=affected[1] AND r.epoch=s.epoch AND r."serverId"=s."serverId"
   AND s.state='RECONCILING' AND f.epoch=s.epoch AND f."desiredState"='RECONCILING' AND server."revokedAt" IS NULL
   AND w."beforeHash" IS NOT DISTINCT FROM CASE WHEN TG_OP='INSERT' THEN NULL ELSE encode(sha256(convert_to(to_jsonb(OLD)::text,'UTF8')),'hex') END
   AND w."afterHash" IS NOT DISTINCT FROM CASE WHEN TG_OP='DELETE' THEN NULL ELSE encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex') END
 ) THEN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
 END IF;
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


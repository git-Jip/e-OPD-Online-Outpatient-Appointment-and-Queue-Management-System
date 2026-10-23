BEGIN;
-- OLD and NEW are evaluated separately, so moves between doctors/dates/parents
-- must own BOTH sides. Retained preparations remain protected after expiry.
CREATE FUNCTION "LanAffectedScopes"(kind text,r jsonb) RETURNS TABLE(id uuid) LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT s.id FROM public."LanClinicScope" s JOIN public."LanScopeFence" f ON f."scopeId"=s.id
 WHERE r IS NOT NULL AND (
  (kind='Appointment' AND s."doctorId"::text=r->>'doctorId' AND s."clinicDate"=(r->>'appointmentDate')::date)
  OR (kind='QueueSession' AND s."doctorId"::text=r->>'doctorId' AND s."clinicDate"=(r->>'queueDate')::date)
  OR (kind='DoctorProfile' AND s."doctorId"::text=r->>'id')
  OR (kind='DoctorServicePriceRule' AND s."doctorId"::text=r->>'doctorId')
  OR (kind='DoctorSchedule' AND s."doctorId"::text=r->>'doctorId' AND s."clinicDate">=(r->>'effectiveFrom')::date
    AND (r->>'effectiveUntil' IS NULL OR s."clinicDate"<=(r->>'effectiveUntil')::date)
    AND (ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'])[extract(isodow FROM s."clinicDate")::int]=r->>'dayOfWeek')
  OR (kind='ScheduleException' AND s."doctorId"::text=r->>'doctorId' AND s."clinicDate"=(r->>'exceptionDate')::date)
  OR kind='ServicePriceRule'
  OR (kind='DiscountRule' AND (r->>'effectiveFrom' IS NULL OR s."clinicDate">=(r->>'effectiveFrom')::date)
    AND (r->>'effectiveUntil' IS NULL OR s."clinicDate"<=(r->>'effectiveUntil')::date))
  OR EXISTS (SELECT 1 FROM public."QueueSession" qs WHERE qs."doctorId"=s."doctorId" AND qs."queueDate"=s."clinicDate" AND
    ((kind='QueueEntry' AND qs.id::text=r->>'queueSessionId') OR (kind='PriorityRequest' AND EXISTS (
      SELECT 1 FROM public."QueueEntry" q WHERE q."queueSessionId"=qs.id AND q.id::text=r->>'queueEntryId'))))
  OR EXISTS (SELECT 1 FROM public."Appointment" a WHERE a."doctorId"=s."doctorId" AND a."appointmentDate"=s."clinicDate" AND (
    (kind='PatientProfile' AND a."patientId"::text=r->>'id')
    OR (kind IN ('MedicalRequest','PriorityRequest','Payment') AND a.id::text=r->>'appointmentId')
    OR (kind='Payment' AND EXISTS (SELECT 1 FROM public."MedicalRequest" m WHERE m.id::text=r->>'medicalRequestId' AND m."appointmentId"=a.id))
    OR (kind IN ('PaymentLineItem','PaymentDiscount','PaymentCheckoutSession') AND EXISTS (
      SELECT 1 FROM public."Payment" p LEFT JOIN public."MedicalRequest" m ON m.id=p."medicalRequestId"
      WHERE p.id::text=r->>'paymentId' AND (p."appointmentId"=a.id OR m."appointmentId"=a.id)))
    OR (kind='User' AND EXISTS(SELECT 1 FROM public."PatientProfile" p WHERE p.id=a."patientId" AND p."userId"::text=r->>'id'))
    OR (kind='ArchiveRecord' AND r->>'entityType'='PATIENT' AND a."patientId"::text=r->>'entityId')))
  OR EXISTS (SELECT 1 FROM public."LanPreparation" prep JOIN public."LanPreparedSnapshot" snap ON snap."preparationId"=prep.id
    JOIN public."PatientProfile" p ON (snap.manifest #> '{payload,selectedPatientIds}') ? p.id::text
    WHERE prep."scopeId"=s.id AND prep.epoch=s.epoch AND (
      (kind='PatientProfile' AND p.id::text=r->>'id') OR (kind='User' AND p."userId"::text=r->>'id')
      OR (kind='ArchiveRecord' AND ((r->>'entityType'='PATIENT' AND p.id::text=r->>'entityId') OR (r->>'entityType'='USER' AND p."userId"::text=r->>'entityId')))))
  OR EXISTS (SELECT 1 FROM public."LanPreparation" prep JOIN public."User" u ON u.id=prep."userId"
    LEFT JOIN public."LanPreparationAccess" access ON access."preparationId"=prep.id
    WHERE prep."scopeId"=s.id AND prep.epoch=s.epoch AND (
      (kind='User' AND u.id::text=r->>'id')
      OR (kind IN ('StaffProfile','DoctorSecretaryProfile','UserMfaFactor') AND u.id::text=r->>'userId')
      OR (kind='UserMfaSession' AND u.id::text=r->>'userId' AND access."clerkSessionId"=r->>'clerkSessionId')
      OR (kind='ArchiveRecord' AND r->>'entityType'='USER' AND u.id::text=r->>'entityId')
      OR (kind='Role' AND EXISTS(SELECT 1 FROM public."Role" role WHERE role.id::text=r->>'id' AND role.code=prep."roleCode"))
      OR (kind='RolePermission' AND EXISTS(SELECT 1 FROM public."Role" role WHERE role.id::text=r->>'roleId' AND role.code=prep."roleCode"))
      OR (kind='Permission' AND EXISTS(SELECT 1 FROM public."Role" role JOIN public."RolePermission" rp ON rp."roleId"=role.id
        WHERE rp."permissionId"::text=r->>'id' AND role.code=prep."roleCode"))))
  OR (kind IN ('User','Role','RolePermission','Permission','ArchiveRecord') AND EXISTS(
    SELECT 1 FROM public."DoctorProfile" d JOIN public."User" u ON u.id=d."userId" WHERE d.id=s."doctorId" AND (
      (kind='User' AND u.id::text=r->>'id') OR (kind='Role' AND u."roleId"::text=r->>'id')
      OR (kind='RolePermission' AND u."roleId"::text=r->>'roleId')
      OR (kind='Permission' AND EXISTS(SELECT 1 FROM public."RolePermission" rp WHERE rp."roleId"=u."roleId" AND rp."permissionId"::text=r->>'id'))
      OR (kind='ArchiveRecord' AND r->>'entityType'='USER' AND u.id::text=r->>'entityId'))))
 ) ORDER BY s.id;
$$;
CREATE FUNCTION "LanFence_row"() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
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
CREATE FUNCTION "LanFence_no_truncate"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public."LanScopeFence") THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: protected evidence forbids truncate'; END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['User','PatientProfile','DoctorProfile','DoctorSecretaryProfile','StaffProfile','Role','Permission','RolePermission',
  'UserMfaFactor','UserMfaSession','DoctorSchedule','ScheduleException','Appointment','QueueSession','QueueEntry','PriorityRequest',
  'MedicalRequest','Payment','PaymentCheckoutSession','PaymentLineItem','PaymentDiscount','DoctorServicePriceRule','ServicePriceRule','DiscountRule','ArchiveRecord'] LOOP
  EXECUTE format('CREATE TRIGGER "LanFence_row" BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION "LanFence_row"()',name);
  EXECUTE format('CREATE TRIGGER "LanFence_no_truncate" BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_no_truncate"()',name);
 END LOOP;
END $$;
COMMIT;

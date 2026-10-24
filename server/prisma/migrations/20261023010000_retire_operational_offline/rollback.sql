-- Operator-only rollback prerequisite: stop ALL application writers/workers and
-- keep every local appliance/device disconnected from operational use. Deploy
-- the matching prior application only after this transaction commits. Inventory
-- retained journals and requalify NEW preparation against current online data;
-- restoring SQL does not authorize reusing any old grant, snapshot or appliance.
-- This file does not authorize live rollback or historical migration reversal.
-- It restores enforcement only; no retained record or schema history is deleted.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;

DO $$
DECLARE
  ordinary_tables constant text[] := ARRAY[
    'User','PatientProfile','DoctorProfile','DoctorSecretaryProfile','StaffProfile',
    'Role','Permission','RolePermission','UserMfaFactor','UserMfaSession',
    'DoctorSchedule','ScheduleException','Appointment','QueueSession','QueueEntry',
    'PriorityRequest','MedicalRequest','Payment','PaymentCheckoutSession',
    'PaymentLineItem','PaymentDiscount','DoctorServicePriceRule','ServicePriceRule',
    'DiscountRule','ArchiveRecord'
  ];
  archive_tables constant text[] := ARRAY[
    'OfflineDevice','OfflineVaultRecoveryEnvelope','OfflineAccessGrant',
    'OfflineQueueClaim','OfflineAuthorityChallenge','OfflineGrantActivation',
    'OfflineActionReceipt','OfflineApplicationWork','OfflinePatientRegistrationDraft',
    'OfflineConsultationHistory','OfflineHistoryDiagnosisNote','OfflineDiagnosisDraft',
    'OfflineBillDraft','OfflineCashCapture',
    'LanServer','LanClinicScope','LanPreparation','LanCloudCheckpoint',
    'LanOperationReceipt','LanEpochSeal','LanHandover','LanApplicationWork',
    'LanReviewOutcome','LanApplicationMapping','LanReconciliationWrite',
    'LanCashSettlement','LanPreparationAccess','LanPreparedSnapshot','LanScopeFence',
    'LanWriteIntent','LanFenceDeployment','LanGatewayEvidence',
    'LanGatewayApplication','LanProviderResolution'
  ];
  table_name text;
  trigger_name text;
  lock_targets text;
  signature text;
BEGIN
  SELECT string_agg(format('public.%I', name), ', ' ORDER BY name)
    INTO lock_targets FROM unnest(ordinary_tables || archive_tables) AS names(name);
  EXECUTE 'LOCK TABLE ' || lock_targets || ' IN ACCESS EXCLUSIVE MODE';
  PERFORM pg_advisory_xact_lock(1818324556, 42);

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
      AND (c.relname LIKE 'Offline%' OR c.relname LIKE 'Lan%')
      AND NOT c.relname = ANY(archive_tables)
  ) THEN
    RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: unknown operational archive table' USING ERRCODE = '23514';
  END IF;
  FOREACH table_name IN ARRAY ordinary_tables LOOP
    FOREACH trigger_name IN ARRAY ARRAY['LanFence_statement','LanFence_row','LanFence_no_truncate'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        WHERE t.tgrelid = to_regclass(format('public.%I', table_name))
          AND t.tgname = trigger_name AND NOT t.tgisinternal
          AND t.tgenabled = 'D' AND t.tgnargs = 0 AND t.tgqual IS NULL
          AND NOT t.tgdeferrable AND NOT t.tginitdeferred
          AND t.tgfoid = to_regprocedure(format('public.%I()', trigger_name))
          AND t.tgtype = CASE trigger_name
            WHEN 'LanFence_statement' THEN 62
            WHEN 'LanFence_row' THEN 31
            WHEN 'LanFence_no_truncate' THEN 34 END
      ) THEN
        RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: expected retired trigger %.%', table_name, trigger_name
          USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END LOOP;
  FOREACH table_name IN ARRAY archive_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger t
      WHERE t.tgrelid = to_regclass(format('public.%I', table_name))
        AND t.tgname = 'OperationalOfflineArchive_readonly' AND NOT t.tgisinternal
        AND t.tgenabled = 'A' AND t.tgnargs = 0 AND t.tgqual IS NULL
        AND t.tgtype = 62 AND NOT t.tgdeferrable AND NOT t.tginitdeferred
        AND t.tgfoid = to_regprocedure('public."OperationalOfflineArchive_reject"()')
    ) THEN
      RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: expected complete archive seal on %', table_name
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY[
    'public."LanFence_shared"()', 'public."LanFence_bump"()',
    'public."LanFence_restore_begin"(uuid)', 'public."LanFence_restore_end"(uuid)'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(signature)
        AND p.prosecdef AND strpos(p.prosrc, 'OFFLINE_MODE_RETIRED:') > 0
    ) THEN
      RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: expected retired barrier function %', signature
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public."LanFenceDeployment" WHERE id = 1)
    OR EXISTS (SELECT 1 FROM public."LanFenceDeployment" WHERE maintenance OR "maintenanceToken" IS NOT NULL) THEN
    RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: deployment maintenance or missing generation' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanScopeFence")
    OR EXISTS (SELECT 1 FROM public."LanClinicScope" WHERE state NOT IN ('UNPREPARED','CLOUD'))
    OR EXISTS (SELECT 1 FROM public."LanWriteIntent" WHERE state IN ('RESERVED','ACKNOWLEDGED'))
    OR EXISTS (SELECT 1 FROM public."LanPreparation" WHERE "revokedAt" IS NULL AND "expiresAt" > clock_timestamp())
    OR EXISTS (SELECT 1 FROM public."LanHandover" WHERE "acceptedAt" IS NULL OR "acceptedProof" IS NULL OR "acceptedXid" IS NULL)
    OR EXISTS (
      SELECT 1 FROM public."LanOperationReceipt" r LEFT JOIN public."LanApplicationWork" w ON w."receiptId" = r.id
      WHERE w.state IS NULL OR w.state NOT IN ('APPLIED','RESOLVED')
    )
    OR EXISTS (
      SELECT 1 FROM public."LanGatewayEvidence" e LEFT JOIN public."LanGatewayApplication" a ON a."evidenceId" = e.id
      WHERE a.state IS NULL OR a.state <> 'APPLIED'
    ) THEN
    RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: retained LAN authority or unresolved work' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
      SELECT 1 FROM public."OfflineAccessGrant"
      WHERE "revokedAt" IS NULL AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')
    )
    OR EXISTS (SELECT 1 FROM public."OfflineQueueClaim" WHERE "releasedAt" IS NULL)
    OR EXISTS (SELECT 1 FROM public."OfflineActionReceipt" WHERE state NOT IN ('APPLIED','RESOLVED'))
    OR EXISTS (SELECT 1 FROM public."OfflineApplicationWork" WHERE "processedVersion" < "wakeVersion") THEN
    RAISE EXCEPTION 'OFFLINE_ROLLBACK_UNSAFE: retained offline authority or unresolved work' USING ERRCODE = '23514';
  END IF;

  -- ENABLE restores the original 'O' state; definitions were never dropped.
  FOREACH table_name IN ARRAY ordinary_tables LOOP
    FOREACH trigger_name IN ARRAY ARRAY['LanFence_statement','LanFence_row','LanFence_no_truncate'] LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER %I', table_name, trigger_name);
    END LOOP;
  END LOOP;
  FOREACH table_name IN ARRAY archive_tables LOOP
    EXECUTE format('DROP TRIGGER "OperationalOfflineArchive_readonly" ON public.%I', table_name);
  END LOOP;
END $$;

-- Latest pre-retirement definitions, from lan_writer_barrier and lan_restore_guard.
CREATE OR REPLACE FUNCTION public."LanFence_shared"() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE version bigint; restoring boolean;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock_shared(1818324556,42);
 SELECT generation,maintenance INTO version,restoring FROM public."LanFenceDeployment" WHERE id=1 FOR SHARE;
 IF NOT FOUND OR restoring THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: deployment maintenance or missing generation'; END IF;
 RETURN version;
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_bump"() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE version bigint;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_catalog.pg_backend_pid() AND locktype='advisory'
   AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) THEN
   RAISE EXCEPTION 'A pinned exclusive deployment barrier is required';
 END IF;
 UPDATE public."LanFenceDeployment" SET generation=generation+1 WHERE id=1 RETURNING generation INTO version;
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing deployment generation'; END IF;
 RETURN version;
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_restore_begin"(token uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
   AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) THEN RAISE EXCEPTION 'Pinned restore barrier required'; END IF;
 PERFORM 1 FROM public."LanFenceDeployment" WHERE id=1 AND NOT maintenance FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public."LanScopeFence") THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: retained ownership or another restore'; END IF;
 UPDATE public."LanFenceDeployment" SET generation=generation+1,maintenance=true,"maintenanceToken"=token WHERE id=1;
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_restore_end"(token uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
   AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) THEN RAISE EXCEPTION 'Pinned restore barrier required'; END IF;
 UPDATE public."LanFenceDeployment" SET generation=generation+1,maintenance=false,"maintenanceToken"=NULL WHERE id=1 AND "maintenanceToken"=token;
END $$;
DROP FUNCTION public."OperationalOfflineArchive_reject"();
COMMIT;

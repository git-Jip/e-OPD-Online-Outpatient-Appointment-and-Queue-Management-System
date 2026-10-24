-- Deployment prerequisite: inventory and quiesce ALL cloud writers/workers and
-- local appliances/devices first, including disconnected installations. Drain or
-- reconcile their journals before running this migration. SQL cannot discover
-- unsent records on a browser or appliance, and expiry does not prove closure.
-- Do not serve mixed application versions across this transition. Start only
-- the online-only application after this transaction commits successfully.
-- This file supplies a migration; it does not authorize a live deployment.
-- Retained fences are deliberately NOT removed, even when their scope is CLOUD.
-- A retained fence or unresolved record requires a separate, reviewed recovery.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;

CREATE FUNCTION public."OperationalOfflineArchive_reject"() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'OFFLINE_MODE_RETIRED: % is retained read-only evidence', TG_TABLE_NAME
    USING ERRCODE = '23514';
END $$;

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
  -- Lock every table in one deterministic order BEFORE reading preflight state.
  -- Existing writers can take relation/advisory locks in another order: a lock
  -- timeout or deadlock must abort this entire transaction, never bypass checks.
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
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unknown operational archive table'
      USING ERRCODE = '23514';
  END IF;

  -- Only disable the precise, originally enabled ordinary-table guards. Keep
  -- their definitions/OIDs and all unrelated triggers unchanged for rollback.
  FOREACH table_name IN ARRAY ordinary_tables LOOP
    FOREACH trigger_name IN ARRAY ARRAY['LanFence_statement','LanFence_row','LanFence_no_truncate'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger t
        WHERE t.tgrelid = to_regclass(format('public.%I', table_name))
          AND t.tgname = trigger_name AND NOT t.tgisinternal
          AND t.tgenabled = 'O' AND t.tgnargs = 0 AND t.tgqual IS NULL
          AND NOT t.tgdeferrable AND NOT t.tginitdeferred
          AND t.tgfoid = to_regprocedure(format('public.%I()', trigger_name))
          AND t.tgtype = CASE trigger_name
            WHEN 'LanFence_statement' THEN 62
            WHEN 'LanFence_row' THEN 31
            WHEN 'LanFence_no_truncate' THEN 34 END
      ) THEN
        RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: expected enabled trigger %.%', table_name, trigger_name
          USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY[
    'public."LanFence_shared"()', 'public."LanFence_bump"()',
    'public."LanFence_restore_begin"(uuid)', 'public."LanFence_restore_end"(uuid)'
  ] LOOP
    IF to_regprocedure(signature) IS NULL THEN
      RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: missing barrier function %', signature
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public."LanFenceDeployment" WHERE id = 1)
    OR EXISTS (SELECT 1 FROM public."LanFenceDeployment" WHERE maintenance OR "maintenanceToken" IS NOT NULL) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: deployment maintenance or missing generation'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanScopeFence") THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: retained LAN scope fence requires reviewed recovery'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanClinicScope" WHERE state NOT IN ('UNPREPARED','CLOUD')) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: active or unresolved LAN ownership'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanWriteIntent" WHERE state IN ('RESERVED','ACKNOWLEDGED')) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: pending LAN write intent'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanPreparation" WHERE "revokedAt" IS NULL AND "expiresAt" > clock_timestamp()) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unexpired LAN preparation'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."LanOperationReceipt" r
    LEFT JOIN public."LanApplicationWork" w ON w."receiptId" = r.id
    WHERE w.state IS NULL OR w.state NOT IN ('APPLIED','RESOLVED')
  ) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unresolved LAN operation receipt'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."LanGatewayEvidence" e
    LEFT JOIN public."LanGatewayApplication" a ON a."evidenceId" = e.id
    WHERE a.state IS NULL OR a.state <> 'APPLIED'
  ) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unresolved LAN gateway evidence'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."LanHandover" WHERE "acceptedAt" IS NULL OR "acceptedProof" IS NULL OR "acceptedXid" IS NULL) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unaccepted LAN handover'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public."OfflineAccessGrant"
    WHERE "revokedAt" IS NULL AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')
  ) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unexpired offline access grant'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."OfflineQueueClaim" WHERE "releasedAt" IS NULL) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unreleased offline queue claim'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."OfflineActionReceipt" WHERE state NOT IN ('APPLIED','RESOLVED')) THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: unresolved offline action receipt'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public."OfflineApplicationWork" WHERE "processedVersion" < "wakeVersion") THEN
    RAISE EXCEPTION 'OFFLINE_RETIREMENT_UNSAFE: pending offline application work'
      USING ERRCODE = '23514';
  END IF;

  FOREACH table_name IN ARRAY ordinary_tables LOOP
    FOREACH trigger_name IN ARRAY ARRAY['LanFence_statement','LanFence_row','LanFence_no_truncate'] LOOP
      EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER %I', table_name, trigger_name);
    END LOOP;
  END LOOP;
  FOREACH table_name IN ARRAY archive_tables LOOP
    EXECUTE format(
      'CREATE TRIGGER "OperationalOfflineArchive_readonly" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public."OperationalOfflineArchive_reject"()',
      table_name
    );
    -- Retained evidence must also remain sealed during replica-mode writes.
    EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER "OperationalOfflineArchive_readonly"', table_name);
  END LOOP;
END $$;

-- Keep these entry points present but terminal so older operational callers
-- cannot mistake a missing guard or no-op barrier for successful admission.
CREATE OR REPLACE FUNCTION public."LanFence_shared"() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'OFFLINE_MODE_RETIRED: LAN writer admission is retired' USING ERRCODE = '23514';
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_bump"() RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'OFFLINE_MODE_RETIRED: LAN preparation is retired' USING ERRCODE = '23514';
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_restore_begin"(token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'OFFLINE_MODE_RETIRED: LAN restore admission is retired' USING ERRCODE = '23514';
END $$;
CREATE OR REPLACE FUNCTION public."LanFence_restore_end"(token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'OFFLINE_MODE_RETIRED: LAN restore admission is retired' USING ERRCODE = '23514';
END $$;
COMMIT;

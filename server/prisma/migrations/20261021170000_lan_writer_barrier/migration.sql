BEGIN;
CREATE TABLE "LanFenceDeployment" (id INTEGER PRIMARY KEY CHECK (id=1), generation BIGINT NOT NULL DEFAULT 0 CHECK (generation>=0));
INSERT INTO "LanFenceDeployment" (id) VALUES (1);
ALTER TABLE "LanWriteIntent" ADD COLUMN "hasDomainWrites" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "LanWriteIntent" ADD CONSTRAINT "LanIntent_dirty_terminal" CHECK (NOT "hasDomainWrites" OR ("ownerXid" IS NOT NULL AND state<>'ABORTED'));
CREATE OR REPLACE FUNCTION "LanIntent_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'LAN intent evidence cannot be deleted'; END IF;
 IF (to_jsonb(NEW)-ARRAY['state','blockedAck','ownerXid','terminalAt','hasDomainWrites']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','blockedAck','ownerXid','terminalAt','hasDomainWrites'])
   OR (OLD.state IN ('COMMITTED','ABORTED') AND NEW IS DISTINCT FROM OLD)
   OR (OLD.state='ACKNOWLEDGED' AND NEW.state='RESERVED') OR (OLD.state='RESERVED' AND NEW.state='COMMITTED')
   OR (OLD."blockedAck" IS NOT NULL AND NEW."blockedAck" IS DISTINCT FROM OLD."blockedAck")
   OR (OLD."ownerXid" IS NOT NULL AND NEW."ownerXid" IS DISTINCT FROM OLD."ownerXid")
   OR (NEW."ownerXid" IS NOT NULL AND NEW."ownerXid"<>pg_current_xact_id()::text AND NEW."ownerXid" IS DISTINCT FROM OLD."ownerXid") THEN
   RAISE EXCEPTION 'LAN intent identity and terminal provenance are immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION "LanFence_generation_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.id<>OLD.id OR NEW.generation<=OLD.generation THEN RAISE EXCEPTION 'Deployment provenance cannot be removed or regress'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanFence_generation_preserve" BEFORE UPDATE OR DELETE ON "LanFenceDeployment" FOR EACH ROW EXECUTE FUNCTION "LanFence_generation_preserve"();
CREATE FUNCTION "LanFence_shared"() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE version bigint;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock_shared(1818324556,42);
 SELECT generation INTO version FROM public."LanFenceDeployment" WHERE id=1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: missing deployment generation'; END IF;
 RETURN version;
END $$;
CREATE FUNCTION "LanFence_bump"() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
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
CREATE FUNCTION "LanFence_statement"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public."LanFence_shared"();
 RETURN NULL;
END $$;
DO $$ DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['User','PatientProfile','DoctorProfile','DoctorSecretaryProfile','StaffProfile','Role','Permission','RolePermission',
  'UserMfaFactor','UserMfaSession','DoctorSchedule','ScheduleException','Appointment','QueueSession','QueueEntry','PriorityRequest',
  'MedicalRequest','Payment','PaymentCheckoutSession','PaymentLineItem','PaymentDiscount','DoctorServicePriceRule','ServicePriceRule','DiscountRule','ArchiveRecord'] LOOP
  EXECUTE format('CREATE TRIGGER "LanFence_statement" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"()',name);
 END LOOP;
END $$;
CREATE FUNCTION "LanIntent_dirty_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD."hasDomainWrites" AND NOT NEW."hasDomainWrites") OR (NEW."hasDomainWrites" AND NOT OLD."hasDomainWrites"
   AND NEW."ownerXid" IS DISTINCT FROM pg_current_xact_id()::text) THEN RAISE EXCEPTION 'Protected mutation evidence cannot be forged or regress'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanIntent_dirty_preserve" BEFORE UPDATE ON "LanWriteIntent" FOR EACH ROW EXECUTE FUNCTION "LanIntent_dirty_preserve"();
COMMIT;

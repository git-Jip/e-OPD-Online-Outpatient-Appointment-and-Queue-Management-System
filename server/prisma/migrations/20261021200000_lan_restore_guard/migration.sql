BEGIN;
ALTER TABLE "LanFenceDeployment" ADD COLUMN maintenance BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN "maintenanceToken" UUID;
ALTER TABLE "LanFenceDeployment" ADD CONSTRAINT "LanFence_maintenance_binding" CHECK (maintenance=("maintenanceToken" IS NOT NULL));
CREATE OR REPLACE FUNCTION "LanFence_shared"() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE version bigint; restoring boolean;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock_shared(1818324556,42);
 SELECT generation,maintenance INTO version,restoring FROM public."LanFenceDeployment" WHERE id=1 FOR SHARE;
 IF NOT FOUND OR restoring THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: deployment maintenance or missing generation'; END IF;
 RETURN version;
END $$;
CREATE FUNCTION "LanFence_restore_begin"(token uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
   AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) THEN RAISE EXCEPTION 'Pinned restore barrier required'; END IF;
 PERFORM 1 FROM public."LanFenceDeployment" WHERE id=1 AND NOT maintenance FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public."LanScopeFence") THEN RAISE EXCEPTION 'CLINIC_SCOPE_PAUSED: retained ownership or another restore'; END IF;
 UPDATE public."LanFenceDeployment" SET generation=generation+1,maintenance=true,"maintenanceToken"=token WHERE id=1;
END $$;
CREATE FUNCTION "LanFence_restore_end"(token uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory'
   AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted) THEN RAISE EXCEPTION 'Pinned restore barrier required'; END IF;
 UPDATE public."LanFenceDeployment" SET generation=generation+1,maintenance=false,"maintenanceToken"=NULL WHERE id=1 AND "maintenanceToken"=token;
END $$;
CREATE TRIGGER "LanFence_activation" BEFORE INSERT OR UPDATE ON "LanScopeFence" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
CREATE TRIGGER "LanFence_intent_statement" BEFORE INSERT OR UPDATE OR DELETE ON "LanWriteIntent" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
CREATE TRIGGER "LanFence_scope_statement" BEFORE INSERT OR UPDATE OR DELETE ON "LanClinicScope" FOR EACH STATEMENT EXECUTE FUNCTION "LanFence_statement"();
COMMIT;

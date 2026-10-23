BEGIN;
-- CreateEnum
CREATE TYPE "LanScopeState" AS ENUM ('UNPREPARED', 'CLOUD', 'LOCAL', 'RECONCILING', 'HANDOVER', 'PAUSED');

-- CreateTable
CREATE TABLE "LanServer" (
    "id" UUID NOT NULL,
    "installationId" UUID NOT NULL,
    "publicKeyId" VARCHAR(100) NOT NULL,
    "publicKey" JSONB NOT NULL,
    "enrolledAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LanServer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LanClinicScope" (
    "id" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "clinicDate" DATE NOT NULL,
    "serverId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL DEFAULT 1,
    "checkpoint" BIGINT NOT NULL DEFAULT 0,
    "state" "LanScopeState" NOT NULL DEFAULT 'UNPREPARED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanClinicScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LanPreparation" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "userId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "roleCode" "RoleCode" NOT NULL,
    "manifestHash" CHAR(64) NOT NULL,
    "protocolVersion" INTEGER NOT NULL DEFAULT 1,
    "snapshotVersion" INTEGER NOT NULL DEFAULT 1,
    "checkpoint" BIGINT NOT NULL,
    "preparedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LanPreparation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LanServer_installationId_key" ON "LanServer"("installationId");

-- CreateIndex
CREATE UNIQUE INDEX "LanServer_publicKeyId_key" ON "LanServer"("publicKeyId");

-- CreateIndex
CREATE UNIQUE INDEX "LanClinicScope_doctorId_clinicDate_key" ON "LanClinicScope"("doctorId", "clinicDate");

-- CreateIndex
CREATE UNIQUE INDEX "LanClinicScope_id_serverId_key" ON "LanClinicScope"("id", "serverId");

-- CreateIndex
CREATE INDEX "LanPreparation_scopeId_epoch_expiresAt_idx" ON "LanPreparation"("scopeId", "epoch", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LanPreparation_id_scopeId_serverId_key" ON "LanPreparation"("id", "scopeId", "serverId");

-- AddForeignKey
ALTER TABLE "LanClinicScope" ADD CONSTRAINT "LanClinicScope_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "LanServer"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanClinicScope" ADD CONSTRAINT "LanClinicScope_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanPreparation" ADD CONSTRAINT "LanPreparation_scopeId_serverId_fkey" FOREIGN KEY ("scopeId", "serverId") REFERENCES "LanClinicScope"("id", "serverId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanPreparation" ADD CONSTRAINT "LanPreparation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LanClinicScope" ADD CONSTRAINT "LanScope_positive_counters"
  CHECK ("epoch" > 0 AND "checkpoint" >= 0);
ALTER TABLE "LanServer" ADD CONSTRAINT "LanServer_public_key_object"
  CHECK (jsonb_typeof("publicKey") = 'object');
ALTER TABLE "LanPreparation" ADD CONSTRAINT "LanPreparation_limits"
  CHECK ("epoch" > 0 AND "checkpoint" >= 0 AND "protocolVersion" = 1 AND "snapshotVersion" = 1
    AND "manifestHash" ~ '^[a-f0-9]{64}$'
    AND "roleCode" IN ('DOCTOR', 'DOCTOR_SECRETARY', 'OPD_STAFF')
    AND "expiresAt" > "preparedAt" AND "expiresAt" <= "preparedAt" + interval '12 hours');

CREATE FUNCTION "LanScope_keep_identity"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'LAN scope provenance cannot be deleted'; END IF;
  IF ROW(NEW."id", NEW."doctorId", NEW."clinicDate", NEW."serverId")
      IS DISTINCT FROM ROW(OLD."id", OLD."doctorId", OLD."clinicDate", OLD."serverId")
    OR NEW."epoch" < OLD."epoch" OR NEW."epoch" > OLD."epoch" + 1
    OR NEW."checkpoint" < OLD."checkpoint" THEN
    RAISE EXCEPTION 'LAN scope identity is immutable and counters cannot regress or skip epochs';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanScope_keep_identity" BEFORE UPDATE OR DELETE ON "LanClinicScope"
  FOR EACH ROW EXECUTE FUNCTION "LanScope_keep_identity"();

CREATE FUNCTION "LanPreparation_validate_identity"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target "LanClinicScope";
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'LAN preparation provenance cannot be deleted'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'revokedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'revokedAt')
      OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") THEN
      RAISE EXCEPTION 'LAN preparation provenance is immutable';
    END IF;
  ELSE
    SELECT * INTO target FROM "LanClinicScope"
      WHERE "id" = NEW."scopeId" AND "serverId" = NEW."serverId" FOR SHARE;
    IF NOT FOUND OR NEW."epoch" <> target."epoch" OR NEW."checkpoint" <> target."checkpoint"
      OR (NEW."preparedAt" AT TIME ZONE 'Asia/Manila')::date <> target."clinicDate"
      OR NEW."expiresAt" > ((target."clinicDate" + 1)::timestamp AT TIME ZONE 'Asia/Manila') THEN
      RAISE EXCEPTION 'LAN preparation must match the current scope checkpoint and clinic day';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanPreparation_validate_identity" BEFORE INSERT OR UPDATE OR DELETE ON "LanPreparation"
  FOR EACH ROW EXECUTE FUNCTION "LanPreparation_validate_identity"();

COMMIT;


BEGIN;
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "LocalScopeState" AS ENUM ('PREPARING', 'READY', 'BLOCKED', 'LOCAL', 'SEALED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LocalSyncState" AS ENUM ('RECEIVED', 'WAITING', 'REVIEW', 'APPLIED', 'RESOLVED');

-- CreateTable
CREATE TABLE "LocalScope" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "clinicDate" DATE NOT NULL,
    "epoch" BIGINT NOT NULL,
    "checkpoint" BIGINT NOT NULL DEFAULT 0,
    "journalSequence" BIGINT NOT NULL DEFAULT 0,
    "state" "LocalScopeState" NOT NULL DEFAULT 'PREPARING',
    "manifestHash" CHAR(64) NOT NULL,
    "protocolVersion" INTEGER NOT NULL DEFAULT 1,
    "snapshotVersion" INTEGER NOT NULL DEFAULT 1,
    "encryptedSnapshot" BYTEA,
    "keyId" VARCHAR(100) NOT NULL,
    "preparedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocalScope_pkey" PRIMARY KEY ("id","epoch")
);

-- CreateTable
CREATE TABLE "LocalGrant" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "userId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "roleCode" VARCHAR(30) NOT NULL,
    "capability" BYTEA NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LocalGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalOperation" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "grantId" UUID NOT NULL,
    "sequence" BIGINT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "encryptedPayload" BYTEA NOT NULL,
    "keyId" VARCHAR(100) NOT NULL,
    "capturedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocalOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalDependency" (
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "operationId" UUID NOT NULL,
    "dependsOnId" UUID NOT NULL,

    CONSTRAINT "LocalDependency_pkey" PRIMARY KEY ("operationId","dependsOnId")
);

-- CreateTable
CREATE TABLE "LocalSyncAck" (
    "operationId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "state" "LocalSyncState" NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocalSyncAck_pkey" PRIMARY KEY ("operationId")
);

-- CreateTable
CREATE TABLE "LocalCanonicalMapping" (
    "operationId" UUID NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "canonicalId" UUID NOT NULL,

    CONSTRAINT "LocalCanonicalMapping_pkey" PRIMARY KEY ("operationId","entityType")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalScope_doctorId_clinicDate_epoch_key" ON "LocalScope"("doctorId", "clinicDate", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalGrant_id_scopeId_epoch_key" ON "LocalGrant"("id", "scopeId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalOperation_scopeId_epoch_sequence_key" ON "LocalOperation"("scopeId", "epoch", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "LocalOperation_id_scopeId_epoch_key" ON "LocalOperation"("id", "scopeId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalSyncAck_receiptId_key" ON "LocalSyncAck"("receiptId");

-- AddForeignKey
ALTER TABLE "LocalGrant" ADD CONSTRAINT "LocalGrant_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalScope"("id", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalOperation" ADD CONSTRAINT "LocalOperation_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalScope"("id", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalOperation" ADD CONSTRAINT "LocalOperation_grantId_scopeId_epoch_fkey" FOREIGN KEY ("grantId", "scopeId", "epoch") REFERENCES "LocalGrant"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalDependency" ADD CONSTRAINT "LocalDependency_operationId_scopeId_epoch_fkey" FOREIGN KEY ("operationId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalDependency" ADD CONSTRAINT "LocalDependency_dependsOnId_scopeId_epoch_fkey" FOREIGN KEY ("dependsOnId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalSyncAck" ADD CONSTRAINT "LocalSyncAck_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "LocalOperation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalCanonicalMapping" ADD CONSTRAINT "LocalCanonicalMapping_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "LocalOperation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LocalScope" ADD CONSTRAINT "LocalScope_limits" CHECK (
  epoch > 0 AND checkpoint >= 0 AND "journalSequence" >= 0 AND "protocolVersion" = 1 AND "snapshotVersion" = 1
  AND "manifestHash" ~ '^[a-f0-9]{64}$' AND length("keyId") > 0
  AND "expiresAt" > "preparedAt" AND "expiresAt" <= "preparedAt" + interval '12 hours'
  AND ("preparedAt" AT TIME ZONE 'Asia/Manila')::date = "clinicDate"
  AND "expiresAt" <= (("clinicDate" + 1)::timestamp AT TIME ZONE 'Asia/Manila')
  AND octet_length("encryptedSnapshot") <= 52428800);
ALTER TABLE "LocalGrant" ADD CONSTRAINT "LocalGrant_limits" CHECK (
  "roleCode" IN ('DOCTOR', 'DOCTOR_SECRETARY', 'OPD_STAFF') AND octet_length(capability) BETWEEN 1 AND 65536);
ALTER TABLE "LocalOperation" ADD CONSTRAINT "LocalOperation_limits" CHECK (
  sequence > 0 AND "payloadHash" ~ '^[a-f0-9]{64}$' AND length(kind) > 0 AND length("keyId") > 0
  AND octet_length("encryptedPayload") BETWEEN 28 AND 1048576);

CREATE FUNCTION "LocalEvidence_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Local evidence cannot be changed or deleted'; END $$;
CREATE TRIGGER "LocalOperation_immutable" BEFORE UPDATE OR DELETE ON "LocalOperation"
  FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE TRIGGER "LocalDependency_immutable" BEFORE UPDATE OR DELETE ON "LocalDependency"
  FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE TRIGGER "LocalMapping_immutable" BEFORE UPDATE OR DELETE ON "LocalCanonicalMapping"
  FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();

CREATE FUNCTION "LocalScope_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."journalSequence" <> 0 THEN RAISE EXCEPTION 'New scope journal must start empty'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Local scope evidence cannot be deleted'; END IF;
  IF ROW(NEW.id, NEW.epoch, NEW."serverId", NEW."doctorId", NEW."clinicDate") IS DISTINCT FROM
     ROW(OLD.id, OLD.epoch, OLD."serverId", OLD."doctorId", OLD."clinicDate")
     OR NEW.checkpoint < OLD.checkpoint OR (NEW."journalSequence" <> OLD."journalSequence" AND
       (NEW."journalSequence" <> OLD."journalSequence" + 1 OR NOT EXISTS
         (SELECT 1 FROM "LocalOperation" o WHERE o."scopeId" = NEW.id AND o.epoch = NEW.epoch AND o.sequence = NEW."journalSequence"))) THEN
    RAISE EXCEPTION 'Local scope identity and counters cannot regress';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalScope_preserve" BEFORE INSERT OR UPDATE OR DELETE ON "LocalScope"
  FOR EACH ROW EXECUTE FUNCTION "LocalScope_preserve"();

CREATE FUNCTION "LocalGrant_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Local grant evidence cannot be deleted'; END IF;
  IF TG_OP = 'UPDATE' AND ((to_jsonb(NEW) - 'revokedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'revokedAt')
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt")) THEN
    RAISE EXCEPTION 'Local grant provenance is immutable';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "LocalScope" s WHERE s.id = NEW."scopeId" AND s.epoch = NEW.epoch
    AND NEW."expiresAt" > s."preparedAt" AND NEW."expiresAt" <= s."expiresAt") THEN
    RAISE EXCEPTION 'Local grant must fit its prepared scope';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalGrant_preserve" BEFORE INSERT OR UPDATE OR DELETE ON "LocalGrant"
  FOR EACH ROW EXECUTE FUNCTION "LocalGrant_preserve"();

CREATE FUNCTION "LocalOperation_sequence"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous bigint;
BEGIN
  SELECT "journalSequence" INTO previous FROM "LocalScope" WHERE id = NEW."scopeId" AND epoch = NEW.epoch FOR UPDATE;
  IF NOT FOUND OR NEW.sequence <> previous + 1 THEN RAISE EXCEPTION 'Local journal sequence must be contiguous'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalOperation_sequence" BEFORE INSERT ON "LocalOperation" FOR EACH ROW EXECUTE FUNCTION "LocalOperation_sequence"();
CREATE FUNCTION "LocalOperation_advance"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "LocalScope" SET "journalSequence" = NEW.sequence WHERE id = NEW."scopeId" AND epoch = NEW.epoch;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalOperation_advance" AFTER INSERT ON "LocalOperation" FOR EACH ROW EXECUTE FUNCTION "LocalOperation_advance"();

CREATE FUNCTION "LocalDependency_order"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "LocalOperation" a, "LocalOperation" b WHERE a.id = NEW."operationId"
    AND b.id = NEW."dependsOnId" AND b.sequence < a.sequence AND a.epoch = b.epoch AND a."scopeId" = b."scopeId") THEN
    RAISE EXCEPTION 'Dependencies must reference earlier operations in the same scope epoch';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalDependency_order" BEFORE INSERT ON "LocalDependency" FOR EACH ROW EXECUTE FUNCTION "LocalDependency_order"();

CREATE FUNCTION "LocalAck_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Local acknowledgment evidence cannot be deleted'; END IF;
  IF TG_OP = 'UPDATE' AND ((to_jsonb(NEW) - ARRAY['state','updatedAt']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['state','updatedAt'])
    OR NEW."updatedAt" < OLD."updatedAt" OR (OLD.state IN ('APPLIED','RESOLVED') AND NEW.state <> OLD.state)
    OR (OLD.state = 'REVIEW' AND NEW.state IN ('RECEIVED','WAITING')) OR (OLD.state = 'WAITING' AND NEW.state = 'RECEIVED')) THEN
    RAISE EXCEPTION 'Acknowledgment identity and progress cannot regress';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "LocalOperation" WHERE id = NEW."operationId" AND "payloadHash" = NEW."payloadHash") THEN
    RAISE EXCEPTION 'Acknowledgment hash mismatch';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalAck_preserve" BEFORE INSERT OR UPDATE OR DELETE ON "LocalSyncAck" FOR EACH ROW EXECUTE FUNCTION "LocalAck_preserve"();
COMMIT;

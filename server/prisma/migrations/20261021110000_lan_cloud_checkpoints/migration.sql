BEGIN;
-- CreateTable
CREATE TABLE "LanCloudCheckpoint" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "intentId" UUID NOT NULL,
    "previousSequence" BIGINT NOT NULL,
    "sequence" BIGINT NOT NULL,
    "committed" BOOLEAN NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanCloudCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LanCloudCheckpoint_scopeId_epoch_sequence_idx" ON "LanCloudCheckpoint"("scopeId", "epoch", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "LanCloudCheckpoint_scopeId_epoch_intentId_key" ON "LanCloudCheckpoint"("scopeId", "epoch", "intentId");

-- CreateIndex
CREATE UNIQUE INDEX "LanCheckpoint_committed_sequence_key" ON "LanCloudCheckpoint"("scopeId", "epoch", "sequence") WHERE ("committed" = true);

-- AddForeignKey
ALTER TABLE "LanCloudCheckpoint" ADD CONSTRAINT "LanCloudCheckpoint_scopeId_serverId_fkey" FOREIGN KEY ("scopeId", "serverId") REFERENCES "LanClinicScope"("id", "serverId") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LanCloudCheckpoint" ADD CONSTRAINT "LanCheckpoint_counters"
 CHECK ("epoch" > 0 AND "previousSequence" >= 0
   AND "sequence" = "previousSequence" + CASE WHEN "committed" THEN 1 ELSE 0 END
   AND "payloadHash" ~ '^[a-f0-9]{64}$' AND jsonb_typeof("changes") = 'array'
   AND octet_length("changes"::text) <= 1048576);
CREATE FUNCTION "LanCheckpoint_allocate"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target "LanClinicScope";
BEGIN
 SELECT * INTO target FROM "LanClinicScope" WHERE "id" = NEW."scopeId" AND "serverId" = NEW."serverId" FOR UPDATE;
 IF NOT FOUND OR NEW."epoch" <> target."epoch" OR NEW."previousSequence" <> target."checkpoint" THEN
   RAISE EXCEPTION 'LAN checkpoint must extend the current scope epoch and sequence';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanCheckpoint_allocate" BEFORE INSERT ON "LanCloudCheckpoint"
 FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_allocate"();
CREATE FUNCTION "LanCheckpoint_advance"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."committed" THEN
   UPDATE "LanClinicScope" SET "checkpoint" = NEW."sequence" WHERE "id" = NEW."scopeId";
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER "LanCheckpoint_advance" AFTER INSERT ON "LanCloudCheckpoint"
 FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_advance"();
CREATE FUNCTION "LanCheckpoint_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'LAN checkpoint provenance is immutable'; END $$;
CREATE TRIGGER "LanCheckpoint_immutable" BEFORE UPDATE OR DELETE ON "LanCloudCheckpoint"
 FOR EACH ROW EXECUTE FUNCTION "LanCheckpoint_immutable"();

COMMIT;


BEGIN;
-- CreateTable
CREATE TABLE "LocalQueueState" (
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "canonicalSessionId" UUID,
    "initializedCheckpoint" BIGINT NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "lastIssuedNumber" INTEGER NOT NULL,
    "currentlyServingNumber" INTEGER,
    "revision" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "LocalQueueState_pkey" PRIMARY KEY ("scopeId","epoch")
);

-- CreateTable
CREATE TABLE "LocalClinicVisit" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "canonicalAppointmentId" UUID,
    "patientId" UUID NOT NULL,
    "scheduleId" UUID,
    "bookingPath" VARCHAR(20) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "status" VARCHAR(30) NOT NULL,
    "checkedInAt" TIMESTAMPTZ(3),
    "encryptedDetails" BYTEA,
    "keyId" VARCHAR(100),

    CONSTRAINT "LocalClinicVisit_pkey" PRIMARY KEY ("id","scopeId","epoch")
);

-- CreateTable
CREATE TABLE "LocalQueueEntry" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "visitId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "queueNumber" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "calledAt" TIMESTAMPTZ(3),
    "consultationAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "skippedAt" TIMESTAMPTZ(3),
    "priorityId" UUID,
    "priorityCategory" VARCHAR(30),
    "priorityStatus" VARCHAR(20),
    "version" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "LocalQueueEntry_pkey" PRIMARY KEY ("id","scopeId","epoch")
);

-- CreateTable
CREATE TABLE "LocalQueueCommand" (
    "operationId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "payloadHash" CHAR(64) NOT NULL,
    "result" JSONB NOT NULL,

    CONSTRAINT "LocalQueueCommand_pkey" PRIMARY KEY ("operationId")
);

-- CreateIndex
CREATE INDEX "LocalClinicVisit_scopeId_epoch_patientId_idx" ON "LocalClinicVisit"("scopeId", "epoch", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalClinicVisit_scopeId_epoch_canonicalAppointmentId_key" ON "LocalClinicVisit"("scopeId", "epoch", "canonicalAppointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalClinicVisit_id_scopeId_epoch_patientId_key" ON "LocalClinicVisit"("id", "scopeId", "epoch", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalQueueEntry_visitId_scopeId_epoch_key" ON "LocalQueueEntry"("visitId", "scopeId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalQueueEntry_visitId_scopeId_epoch_patientId_key" ON "LocalQueueEntry"("visitId", "scopeId", "epoch", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalQueueEntry_scopeId_epoch_queueNumber_key" ON "LocalQueueEntry"("scopeId", "epoch", "queueNumber");

-- CreateIndex
CREATE UNIQUE INDEX "LocalQueueCommand_operationId_scopeId_epoch_key" ON "LocalQueueCommand"("operationId", "scopeId", "epoch");

-- AddForeignKey
ALTER TABLE "LocalQueueState" ADD CONSTRAINT "LocalQueueState_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalScope"("id", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalClinicVisit" ADD CONSTRAINT "LocalClinicVisit_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalQueueState"("scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalQueueEntry" ADD CONSTRAINT "LocalQueueEntry_visitId_scopeId_epoch_patientId_fkey" FOREIGN KEY ("visitId", "scopeId", "epoch", "patientId") REFERENCES "LocalClinicVisit"("id", "scopeId", "epoch", "patientId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalQueueCommand" ADD CONSTRAINT "LocalQueueCommand_operationId_scopeId_epoch_fkey" FOREIGN KEY ("operationId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalQueueCommand" ADD CONSTRAINT "LocalQueueCommand_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalQueueState"("scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LocalQueueState" ADD CONSTRAINT "LocalQueueState_bounds" CHECK (
  status IN ('OPEN','PAUSED','CLOSED') AND "lastIssuedNumber" >= 0 AND revision >= 0 AND
  ("currentlyServingNumber" IS NULL OR "currentlyServingNumber" BETWEEN 1 AND "lastIssuedNumber"));
ALTER TABLE "LocalClinicVisit" ADD CONSTRAINT "LocalClinicVisit_bounds" CHECK (
  "bookingPath" IN ('SCHEDULE','APPOINTMENT') AND "startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND
  "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "startTime" < "endTime" AND
  status IN ('CONFIRMED','CHECKED_IN','IN_QUEUE','IN_CONSULTATION','COMPLETED','NO_SHOW','CANCELLED') AND
  (("encryptedDetails" IS NULL AND "keyId" IS NULL) OR ("encryptedDetails" IS NOT NULL AND "keyId" IS NOT NULL)));
ALTER TABLE "LocalQueueEntry" ADD CONSTRAINT "LocalQueueEntry_bounds" CHECK (
  "queueNumber" > 0 AND version >= 0 AND status IN ('WAITING','CALLED','SERVING','SKIPPED','COMPLETED','CANCELLED') AND
  (("priorityId" IS NULL AND "priorityStatus" IS NULL AND "priorityCategory" IS NULL) OR
   ("priorityId" IS NOT NULL AND "priorityStatus" IN ('PENDING','APPROVED','REJECTED') AND
    "priorityCategory" IN ('SENIOR_CITIZEN','PERSON_WITH_DISABILITY','PREGNANT'))));
CREATE UNIQUE INDEX "LocalQueueEntry_one_active_patient" ON "LocalQueueEntry"("scopeId","epoch","patientId") WHERE status IN ('WAITING','CALLED','SERVING');
CREATE UNIQUE INDEX "LocalQueueEntry_one_active_server" ON "LocalQueueEntry"("scopeId","epoch") WHERE status IN ('CALLED','SERVING');
CREATE TRIGGER "LocalQueueCommand_immutable" BEFORE UPDATE OR DELETE ON "LocalQueueCommand"
  FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
COMMIT;

BEGIN;
-- AlterTable
ALTER TABLE "LocalClinicVisit" ADD COLUMN     "diagnosisVersion" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "LocalDiagnosisRevision" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "visitId" UUID NOT NULL,
    "version" BIGINT NOT NULL,
    "authorUserId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,
    "encryptedContent" BYTEA NOT NULL,
    "keyId" VARCHAR(100) NOT NULL,

    CONSTRAINT "LocalDiagnosisRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalVisitCompletion" (
    "operationId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "visitId" UUID NOT NULL,
    "diagnosisRevisionId" UUID,
    "preparedDiagnosisCheckpoint" BIGINT,
    "diagnosisHash" CHAR(64) NOT NULL,
    "completedByUserId" UUID NOT NULL,
    "completedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocalVisitCompletion_pkey" PRIMARY KEY ("visitId","scopeId","epoch")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalDiagnosisRevision_visitId_scopeId_epoch_version_key" ON "LocalDiagnosisRevision"("visitId", "scopeId", "epoch", "version");

-- CreateIndex
CREATE UNIQUE INDEX "LocalDiagnosisRevision_id_scopeId_epoch_visitId_key" ON "LocalDiagnosisRevision"("id", "scopeId", "epoch", "visitId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalVisitCompletion_operationId_key" ON "LocalVisitCompletion"("operationId");

-- AddForeignKey
ALTER TABLE "LocalDiagnosisRevision" ADD CONSTRAINT "LocalDiagnosisRevision_id_scopeId_epoch_fkey" FOREIGN KEY ("id", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "LocalDiagnosisRevision" ADD CONSTRAINT "LocalDiagnosisRevision_visitId_scopeId_epoch_fkey" FOREIGN KEY ("visitId", "scopeId", "epoch") REFERENCES "LocalClinicVisit"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalVisitCompletion" ADD CONSTRAINT "LocalVisitCompletion_operationId_scopeId_epoch_fkey" FOREIGN KEY ("operationId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "LocalVisitCompletion" ADD CONSTRAINT "LocalVisitCompletion_visitId_scopeId_epoch_fkey" FOREIGN KEY ("visitId", "scopeId", "epoch") REFERENCES "LocalClinicVisit"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalVisitCompletion" ADD CONSTRAINT "LocalVisitCompletion_diagnosisRevisionId_scopeId_epoch_vis_fkey" FOREIGN KEY ("diagnosisRevisionId", "scopeId", "epoch", "visitId") REFERENCES "LocalDiagnosisRevision"("id", "scopeId", "epoch", "visitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "LocalClinicVisit" ADD CONSTRAINT "LocalClinicVisit_diagnosisVersion_bound" CHECK ("diagnosisVersion" >= 0);
ALTER TABLE "LocalDiagnosisRevision" ADD CONSTRAINT "LocalDiagnosisRevision_bounds" CHECK (version > 0 AND octet_length("encryptedContent") BETWEEN 28 AND 6000 AND length("keyId") > 0);
ALTER TABLE "LocalVisitCompletion" ADD CONSTRAINT "LocalVisitCompletion_source" CHECK (("diagnosisRevisionId" IS NOT NULL AND "preparedDiagnosisCheckpoint" IS NULL) OR ("diagnosisRevisionId" IS NULL AND "preparedDiagnosisCheckpoint" IS NOT NULL AND "preparedDiagnosisCheckpoint" >= 0));
ALTER TABLE "LocalVisitCompletion" ADD CONSTRAINT "LocalVisitCompletion_hash" CHECK ("diagnosisHash" ~ '^[a-f0-9]{64}$');
CREATE TRIGGER "LocalDiagnosisRevision_immutable" BEFORE UPDATE OR DELETE ON "LocalDiagnosisRevision" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE TRIGGER "LocalVisitCompletion_immutable" BEFORE UPDATE OR DELETE ON "LocalVisitCompletion" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
COMMIT;

BEGIN;
-- CreateTable
CREATE TABLE "LocalRegistrationDraft" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "creatorUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "version" BIGINT NOT NULL,

    CONSTRAINT "LocalRegistrationDraft_pkey" PRIMARY KEY ("id","scopeId","epoch")
);

-- CreateTable
CREATE TABLE "LocalRegistrationDraftRevision" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "draftId" UUID NOT NULL,
    "version" BIGINT NOT NULL,
    "authorUserId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,
    "encryptedPatient" BYTEA NOT NULL,
    "keyId" VARCHAR(100) NOT NULL,

    CONSTRAINT "LocalRegistrationDraftRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalRegistrationDraftRevision_draftId_scopeId_epoch_versio_key" ON "LocalRegistrationDraftRevision"("draftId", "scopeId", "epoch", "version");

-- AddForeignKey
ALTER TABLE "LocalRegistrationDraft" ADD CONSTRAINT "LocalRegistrationDraft_scopeId_epoch_fkey" FOREIGN KEY ("scopeId", "epoch") REFERENCES "LocalQueueState"("scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalRegistrationDraftRevision" ADD CONSTRAINT "LocalRegistrationDraftRevision_draftId_scopeId_epoch_fkey" FOREIGN KEY ("draftId", "scopeId", "epoch") REFERENCES "LocalRegistrationDraft"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalRegistrationDraftRevision" ADD CONSTRAINT "LocalRegistrationDraftRevision_id_scopeId_epoch_fkey" FOREIGN KEY ("id", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "LocalRegistrationDraft" ADD CONSTRAINT "LocalRegistrationDraft_version" CHECK (version > 0);
ALTER TABLE "LocalRegistrationDraftRevision" ADD CONSTRAINT "LocalRegistrationDraftRevision_bounds" CHECK (version > 0 AND octet_length("encryptedPatient") BETWEEN 28 AND 10000 AND length("keyId") > 0);
CREATE TRIGGER "LocalRegistrationDraftRevision_immutable" BEFORE UPDATE OR DELETE ON "LocalRegistrationDraftRevision" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
COMMIT;

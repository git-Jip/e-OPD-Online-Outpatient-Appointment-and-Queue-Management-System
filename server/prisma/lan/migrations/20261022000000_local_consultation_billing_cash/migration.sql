BEGIN;
-- CreateTable
CREATE TABLE "LocalBill" (
    "id" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "visitId" UUID NOT NULL,
    "canonicalPaymentId" UUID,
    "canonicalBillRevision" INTEGER,
    "sourceCheckpoint" BIGINT NOT NULL,
    "createdByOperationId" UUID NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL,

    CONSTRAINT "LocalBill_pkey" PRIMARY KEY ("id","scopeId","epoch")
);

-- CreateTable
CREATE TABLE "LocalBillRevision" (
    "billId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "version" BIGINT NOT NULL,
    "operationId" UUID,
    "subtotalCents" BIGINT NOT NULL,
    "discountCents" BIGINT NOT NULL,
    "amountDueCents" BIGINT NOT NULL,
    "encryptedSnapshot" BYTEA NOT NULL,
    "keyId" VARCHAR(100) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LocalBillRevision_pkey" PRIMARY KEY ("billId","scopeId","epoch","version")
);

-- CreateTable
CREATE TABLE "LocalCashCapture" (
    "id" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "billVersion" BIGINT NOT NULL,
    "canonicalPaymentId" UUID,
    "hospitalId" VARCHAR(50) NOT NULL,
    "receiptSeries" VARCHAR(50) NOT NULL,
    "receiptNumber" VARCHAR(30) NOT NULL,
    "receiptSeriesKey" VARCHAR(50) NOT NULL,
    "receiptNumberKey" VARCHAR(30) NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "collectorUserId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "collectedAt" TIMESTAMPTZ(3) NOT NULL,
    "externalReference" VARCHAR(150) NOT NULL,

    CONSTRAINT "LocalCashCapture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalBill_createdByOperationId_key" ON "LocalBill"("createdByOperationId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalBill_visitId_scopeId_epoch_key" ON "LocalBill"("visitId", "scopeId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalBill_scopeId_epoch_canonicalPaymentId_key" ON "LocalBill"("scopeId", "epoch", "canonicalPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalBillRevision_operationId_key" ON "LocalBillRevision"("operationId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalBillRevision_billId_scopeId_epoch_version_amountDueCen_key" ON "LocalBillRevision"("billId", "scopeId", "epoch", "version", "amountDueCents");

-- CreateIndex
CREATE UNIQUE INDEX "LocalCashCapture_canonicalPaymentId_key" ON "LocalCashCapture"("canonicalPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "LocalCashCapture_externalReference_key" ON "LocalCashCapture"("externalReference");

-- CreateIndex
CREATE UNIQUE INDEX "LocalCashCapture_billId_scopeId_epoch_key" ON "LocalCashCapture"("billId", "scopeId", "epoch");

-- CreateIndex
CREATE UNIQUE INDEX "LocalCashCapture_hospitalId_receiptSeriesKey_receiptNumberK_key" ON "LocalCashCapture"("hospitalId", "receiptSeriesKey", "receiptNumberKey");

-- AddForeignKey
ALTER TABLE "LocalBill" ADD CONSTRAINT "LocalBill_visitId_scopeId_epoch_fkey" FOREIGN KEY ("visitId", "scopeId", "epoch") REFERENCES "LocalClinicVisit"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalBill" ADD CONSTRAINT "LocalBill_createdByOperationId_scopeId_epoch_fkey" FOREIGN KEY ("createdByOperationId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "LocalBillRevision" ADD CONSTRAINT "LocalBillRevision_billId_scopeId_epoch_fkey" FOREIGN KEY ("billId", "scopeId", "epoch") REFERENCES "LocalBill"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalBillRevision" ADD CONSTRAINT "LocalBillRevision_operationId_scopeId_epoch_fkey" FOREIGN KEY ("operationId", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "LocalCashCapture" ADD CONSTRAINT "LocalCashCapture_billId_scopeId_epoch_fkey" FOREIGN KEY ("billId", "scopeId", "epoch") REFERENCES "LocalBill"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalCashCapture" ADD CONSTRAINT "LocalCashCapture_billId_scopeId_epoch_billVersion_amountCe_fkey" FOREIGN KEY ("billId", "scopeId", "epoch", "billVersion", "amountCents") REFERENCES "LocalBillRevision"("billId", "scopeId", "epoch", "version", "amountDueCents") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalCashCapture" ADD CONSTRAINT "LocalCashCapture_id_scopeId_epoch_fkey" FOREIGN KEY ("id", "scopeId", "epoch") REFERENCES "LocalOperation"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "LocalBill" ADD CONSTRAINT "LocalBill_bounds" CHECK (version >= 0 AND "sourceCheckpoint" >= 0 AND status IN ('DRAFT','POSTED','CASH_RECORDED') AND (("canonicalPaymentId" IS NULL AND "canonicalBillRevision" IS NULL) OR ("canonicalPaymentId" IS NOT NULL AND "canonicalBillRevision" >= 0)));
ALTER TABLE "LocalBillRevision" ADD CONSTRAINT "LocalBillRevision_bounds" CHECK (version >= 0 AND "subtotalCents" BETWEEN 0 AND 100000000 AND "discountCents" BETWEEN 0 AND "subtotalCents" AND "amountDueCents" = "subtotalCents" - "discountCents" AND octet_length("encryptedSnapshot") BETWEEN 28 AND 1048576 AND ((version = 0 AND "operationId" IS NULL) OR (version > 0 AND "operationId" IS NOT NULL)));
ALTER TABLE "LocalCashCapture" ADD CONSTRAINT "LocalCashCapture_bounds" CHECK ("amountCents" BETWEEN 1 AND 100000000 AND "receiptSeriesKey" <> '' AND "receiptNumberKey" ~ '^[0-9]+$');
CREATE TRIGGER "LocalBillRevision_immutable" BEFORE UPDATE OR DELETE ON "LocalBillRevision" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE TRIGGER "LocalCashCapture_immutable" BEFORE UPDATE OR DELETE ON "LocalCashCapture" FOR EACH ROW EXECUTE FUNCTION "LocalEvidence_immutable"();
CREATE FUNCTION "LocalBill_freeze_after_cash"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LocalCashCapture" WHERE "billId"=OLD.id AND "scopeId"=OLD."scopeId" AND epoch=OLD.epoch) THEN
    IF TG_OP='UPDATE' AND OLD.status='POSTED' AND NEW.status='CASH_RECORDED' AND (to_jsonb(OLD)-'status')=(to_jsonb(NEW)-'status') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Captured bill is immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalBill_cash_freeze" BEFORE UPDATE OR DELETE ON "LocalBill" FOR EACH ROW EXECUTE FUNCTION "LocalBill_freeze_after_cash"();
CREATE FUNCTION "LocalBillRevision_capture_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LocalCashCapture" WHERE "billId"=NEW."billId" AND "scopeId"=NEW."scopeId" AND epoch=NEW.epoch) THEN
    RAISE EXCEPTION 'Captured bill cannot be revised' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalBillRevision_cash_freeze" BEFORE INSERT ON "LocalBillRevision" FOR EACH ROW EXECUTE FUNCTION "LocalBillRevision_capture_guard"();
COMMIT;

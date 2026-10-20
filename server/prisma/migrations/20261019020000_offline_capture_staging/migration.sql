BEGIN;

-- CreateEnum
CREATE TYPE "OfflineActionState" AS ENUM ('RECEIVED', 'WAITING_DEPENDENCY', 'NEEDS_REVIEW', 'APPLIED', 'RESOLVED');

-- CreateTable
CREATE TABLE "OfflineActionReceipt" (
    "id" UUID NOT NULL,
    "actionId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "grantId" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "formatVersion" INTEGER NOT NULL DEFAULT 1,
    "payloadHash" CHAR(64) NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    "state" "OfflineActionState" NOT NULL DEFAULT 'RECEIVED',
    "reasonCode" VARCHAR(80),
    "appliedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolutionCode" VARCHAR(80),
    "resolvedByUserId" UUID,
    "resolvedByReceiptId" UUID,
    "canonicalPatientId" UUID,
    "canonicalAppointmentId" UUID,
    "canonicalQueueEntryId" UUID,
    "canonicalPaymentId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),

    CONSTRAINT "OfflineActionReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflinePatientRegistrationDraft" (
    "receiptId" UUID NOT NULL,
    "patient" JSONB NOT NULL,

    CONSTRAINT "OfflinePatientRegistrationDraft_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "OfflineConsultationHistory" (
    "receiptId" UUID NOT NULL,
    "localConsultationId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "baseRevision" INTEGER NOT NULL,
    "baseHistoryHash" CHAR(64),
    "claimId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "clinicDate" DATE NOT NULL,
    "patientId" UUID NOT NULL,
    "appointmentId" UUID,
    "queueEntryId" UUID,
    "baseAppointmentUpdatedAt" TIMESTAMP(3),
    "baseQueueUpdatedAt" TIMESTAMP(3),
    "provisionalLabel" VARCHAR(50),
    "events" JSONB NOT NULL,

    CONSTRAINT "OfflineConsultationHistory_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "OfflineDiagnosisDraft" (
    "receiptId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "appointmentId" UUID NOT NULL,
    "baseAppointmentUpdatedAt" TIMESTAMP(3) NOT NULL,
    "baseDiagnosisHash" CHAR(64) NOT NULL,
    "diagnosis" VARCHAR(1000) NOT NULL,

    CONSTRAINT "OfflineDiagnosisDraft_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "OfflineBillDraft" (
    "receiptId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "historyActionId" UUID,
    "appointmentId" UUID,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "OfflineBillDraft_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "OfflineCashCapture" (
    "receiptId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "billActionId" UUID,
    "existingPaymentId" UUID,
    "billRevision" INTEGER,
    "snapshot" JSONB NOT NULL,
    "amountCollectedCentavos" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "paperReceiptReference" VARCHAR(150) NOT NULL,

    CONSTRAINT "OfflineCashCapture_pkey" PRIMARY KEY ("receiptId")
);

-- CreateIndex
CREATE INDEX "OfflineActionReceipt_ownerUserId_state_receivedAt_idx" ON "OfflineActionReceipt"("ownerUserId", "state", "receivedAt");

-- CreateIndex
CREATE INDEX "OfflineActionReceipt_grantId_idx" ON "OfflineActionReceipt"("grantId");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineActionReceipt_deviceId_actionId_key" ON "OfflineActionReceipt"("deviceId", "actionId");

-- CreateIndex
CREATE INDEX "OfflineConsultationHistory_localConsultationId_revision_idx" ON "OfflineConsultationHistory"("localConsultationId", "revision");

-- CreateIndex
CREATE INDEX "OfflineConsultationHistory_appointmentId_idx" ON "OfflineConsultationHistory"("appointmentId");

-- CreateIndex
CREATE INDEX "OfflineConsultationHistory_claimId_idx" ON "OfflineConsultationHistory"("claimId");

-- CreateIndex
CREATE INDEX "OfflineDiagnosisDraft_doctorId_appointmentId_idx" ON "OfflineDiagnosisDraft"("doctorId", "appointmentId");

-- CreateIndex
CREATE INDEX "OfflineBillDraft_historyActionId_idx" ON "OfflineBillDraft"("historyActionId");

-- CreateIndex
CREATE INDEX "OfflineBillDraft_appointmentId_idx" ON "OfflineBillDraft"("appointmentId");

-- CreateIndex
CREATE INDEX "OfflineCashCapture_billActionId_idx" ON "OfflineCashCapture"("billActionId");

-- CreateIndex
CREATE INDEX "OfflineCashCapture_existingPaymentId_idx" ON "OfflineCashCapture"("existingPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineGrant_receipt_identity_key" ON "OfflineAccessGrant"("id", "deviceId", "ownerUserId");

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_grantId_deviceId_ownerUserId_fkey" FOREIGN KEY ("grantId", "deviceId", "ownerUserId") REFERENCES "OfflineAccessGrant"("id", "deviceId", "ownerUserId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_resolvedByReceiptId_fkey" FOREIGN KEY ("resolvedByReceiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_canonicalPatientId_fkey" FOREIGN KEY ("canonicalPatientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_canonicalAppointmentId_fkey" FOREIGN KEY ("canonicalAppointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_canonicalQueueEntryId_fkey" FOREIGN KEY ("canonicalQueueEntryId") REFERENCES "QueueEntry"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineActionReceipt_canonicalPaymentId_fkey" FOREIGN KEY ("canonicalPaymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflinePatientRegistrationDraft" ADD CONSTRAINT "OfflinePatientRegistrationDraft_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineConsultationHistory" ADD CONSTRAINT "OfflineConsultationHistory_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineConsultationHistory" ADD CONSTRAINT "OfflineConsultationHistory_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "OfflineQueueClaim"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineDiagnosisDraft" ADD CONSTRAINT "OfflineDiagnosisDraft_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineBillDraft" ADD CONSTRAINT "OfflineBillDraft_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineCashCapture" ADD CONSTRAINT "OfflineCashCapture_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Offline evidence is distinct from official clinical/payment state.
ALTER TABLE "OfflineActionReceipt" ADD CONSTRAINT "OfflineReceipt_valid_evidence" CHECK (
  "formatVersion" = 1 AND "kind" IN ('patient.registration', 'queue.history', 'diagnosis.draft', 'bill.draft', 'cash.capture')
  AND "payloadHash" ~ '^[0-9a-f]{64}$' AND "receivedAt" >= "capturedAt" AND "updatedAt" >= "receivedAt"
  AND ("reasonCode" IS NULL OR "reasonCode" ~ '^[A-Z][A-Z0-9_]{0,79}$')
  AND ("resolutionCode" IS NULL OR "resolutionCode" ~ '^[A-Z][A-Z0-9_]{0,79}$')
  AND ("resolvedByReceiptId" IS NULL OR "resolvedByReceiptId" <> "id")
  AND CASE "state"
    WHEN 'RECEIVED' THEN "reasonCode" IS NULL AND "appliedAt" IS NULL AND "resolvedAt" IS NULL
    WHEN 'WAITING_DEPENDENCY' THEN "reasonCode" IS NOT NULL AND "appliedAt" IS NULL AND "resolvedAt" IS NULL
    WHEN 'NEEDS_REVIEW' THEN "reasonCode" IS NOT NULL AND "appliedAt" IS NULL AND "resolvedAt" IS NULL
    WHEN 'APPLIED' THEN "reasonCode" IS NULL AND "appliedAt" IS NOT NULL AND "appliedAt" >= "receivedAt"
      AND "resolvedAt" IS NULL AND CASE "kind"
        WHEN 'patient.registration' THEN "canonicalPatientId" IS NOT NULL
        WHEN 'queue.history' THEN "canonicalAppointmentId" IS NOT NULL
        WHEN 'diagnosis.draft' THEN "canonicalAppointmentId" IS NOT NULL
        ELSE "canonicalPaymentId" IS NOT NULL END
    WHEN 'RESOLVED' THEN "reasonCode" IS NULL AND "appliedAt" IS NULL AND "resolvedAt" IS NOT NULL
      AND "resolvedAt" >= "receivedAt" AND "resolvedByUserId" IS NOT NULL AND "resolutionCode" IS NOT NULL
    ELSE false END
  AND ("state" = 'RESOLVED' OR ("resolutionCode" IS NULL AND "resolvedByUserId" IS NULL AND "resolvedByReceiptId" IS NULL))
  AND ("state" IN ('APPLIED', 'RESOLVED') OR ("canonicalPatientId" IS NULL AND "canonicalAppointmentId" IS NULL
    AND "canonicalQueueEntryId" IS NULL AND "canonicalPaymentId" IS NULL))
);

CREATE FUNCTION "offline_bill_snapshot_valid"(snapshot jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  item jsonb;
  total bigint;
  amount bigint;
  subtotal bigint;
  discount bigint;
  due bigint;
BEGIN
  IF jsonb_typeof(snapshot) IS DISTINCT FROM 'object'
    OR NOT (snapshot ?& ARRAY['rateRuleId', 'rateUpdatedAt', 'rateAmountCentavos', 'lineItems',
      'subtotalCentavos', 'discountCentavos', 'amountDueCentavos'])
    OR jsonb_typeof(snapshot->'lineItems') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(snapshot->'lineItems') > 20 THEN RETURN false; END IF;
  total := (snapshot->>'rateAmountCentavos')::bigint;
  subtotal := (snapshot->>'subtotalCentavos')::bigint;
  discount := (snapshot->>'discountCentavos')::bigint;
  due := (snapshot->>'amountDueCentavos')::bigint;
  IF total IS NULL OR subtotal IS NULL OR discount IS NULL OR due IS NULL
    OR total NOT BETWEEN 0 AND 100000000 OR subtotal NOT BETWEEN 0 AND 100000000
    OR discount NOT BETWEEN 0 AND 100000000 OR due NOT BETWEEN 1 AND 100000000 THEN RETURN false; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(snapshot->'lineItems') LOOP
    IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT (item ?& ARRAY['label', 'amountCentavos'])
      OR length(trim(item->>'label')) < 2 OR length(item->>'label') > 150 THEN RETURN false; END IF;
    amount := (item->>'amountCentavos')::bigint;
    IF amount IS NULL OR amount NOT BETWEEN 1 AND 100000000 THEN RETURN false; END IF;
    total := total + amount;
  END LOOP;
  RETURN total = subtotal AND subtotal - discount = due;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;

ALTER TABLE "OfflinePatientRegistrationDraft" ADD CONSTRAINT "OfflineRegistration_object" CHECK (jsonb_typeof("patient") = 'object');
ALTER TABLE "OfflineConsultationHistory" ADD CONSTRAINT "OfflineHistory_valid_revision" CHECK (
  "revision" > 0 AND "baseRevision" = "revision" - 1
  AND (("baseRevision" = 0) = ("baseHistoryHash" IS NULL))
  AND ("baseHistoryHash" IS NULL OR "baseHistoryHash" ~ '^[0-9a-f]{64}$')
  AND jsonb_typeof("events") = 'array' AND jsonb_array_length("events") BETWEEN 1 AND 128
);
ALTER TABLE "OfflineDiagnosisDraft" ADD CONSTRAINT "OfflineDiagnosis_valid_original" CHECK (
  length(trim("diagnosis")) BETWEEN 3 AND 1000 AND "baseDiagnosisHash" ~ '^[0-9a-f]{64}$'
);
ALTER TABLE "OfflineBillDraft" ADD CONSTRAINT "OfflineBill_valid_original" CHECK (
  ("historyActionId" IS NOT NULL OR "appointmentId" IS NOT NULL)
  AND "offline_bill_snapshot_valid"("snapshot") AND ("snapshot"->>'rateRuleId') IS NOT NULL
);
ALTER TABLE "OfflineCashCapture" ADD CONSTRAINT "OfflineCash_valid_original" CHECK (
  "method" = 'CASH' AND length(trim("paperReceiptReference")) > 0
  AND (("billActionId" IS NULL) <> ("existingPaymentId" IS NULL))
  AND (("existingPaymentId" IS NULL) = ("billRevision" IS NULL))
  AND ("billRevision" IS NULL OR "billRevision" >= 0)
  AND "offline_bill_snapshot_valid"("snapshot")
  AND "amountCollectedCentavos" BETWEEN 1 AND 100000000
  AND "amountCollectedCentavos" >= ("snapshot"->>'amountDueCentavos')::bigint
  AND ("existingPaymentId" IS NOT NULL OR ("snapshot"->>'rateRuleId') IS NOT NULL)
);

CREATE FUNCTION "offline_receipt_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source "OfflineAccessGrant";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Offline receipt identity must remain as a replay tombstone' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO source FROM "OfflineAccessGrant" WHERE "id" = NEW."grantId" FOR SHARE;
    IF NOT FOUND OR NEW."state" <> 'RECEIVED' OR source."activatedAt" IS NULL
      OR source."formatVersion" <> 1 OR NOT (NEW."kind" = ANY(source."allowedActionKinds"))
      OR NEW."capturedAt" < source."activatedAt" OR NEW."capturedAt" >= source."expiresAt" THEN
      RAISE EXCEPTION 'Offline receipt requires original in-window grant provenance' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF (to_jsonb(NEW) - ARRAY['state', 'reasonCode', 'appliedAt', 'resolvedAt', 'resolutionCode', 'resolvedByUserId',
      'resolvedByReceiptId', 'canonicalPatientId', 'canonicalAppointmentId', 'canonicalQueueEntryId', 'canonicalPaymentId', 'updatedAt'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['state', 'reasonCode', 'appliedAt', 'resolvedAt', 'resolutionCode', 'resolvedByUserId',
      'resolvedByReceiptId', 'canonicalPatientId', 'canonicalAppointmentId', 'canonicalQueueEntryId', 'canonicalPaymentId', 'updatedAt'])
      OR (OLD."state" IN ('APPLIED', 'RESOLVED') AND NEW IS DISTINCT FROM OLD)
      OR (OLD."state" <> 'RECEIVED' AND NEW."state" = 'RECEIVED') THEN
      RAISE EXCEPTION 'Offline receipt identity or terminal evidence is immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineReceipt_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflineActionReceipt"
  FOR EACH ROW EXECUTE FUNCTION "offline_receipt_guard"();

CREATE FUNCTION "offline_staging_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  action "OfflineActionReceipt";
  source "OfflineAccessGrant";
  claim "OfflineQueueClaim";
  expected_kind text;
  event jsonb;
  sequence_number integer := 0;
  previous_time timestamp;
  event_time timestamp;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Original offline evidence cannot be overwritten' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO action FROM "OfflineActionReceipt" WHERE "id" = OLD."receiptId" FOR SHARE;
    IF action."state" NOT IN ('APPLIED', 'RESOLVED') THEN
      RAISE EXCEPTION 'Unresolved offline payload must be retained' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  SELECT * INTO action FROM "OfflineActionReceipt" WHERE "id" = NEW."receiptId" FOR SHARE;
  expected_kind := CASE TG_TABLE_NAME
    WHEN 'OfflinePatientRegistrationDraft' THEN 'patient.registration'
    WHEN 'OfflineConsultationHistory' THEN 'queue.history'
    WHEN 'OfflineDiagnosisDraft' THEN 'diagnosis.draft'
    WHEN 'OfflineBillDraft' THEN 'bill.draft'
    WHEN 'OfflineCashCapture' THEN 'cash.capture' END;
  IF NOT FOUND OR action."kind" <> expected_kind OR action."state" <> 'RECEIVED' THEN
    RAISE EXCEPTION 'Offline payload does not match a new receipt' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO source FROM "OfflineAccessGrant" WHERE "id" = action."grantId";
  IF TG_TABLE_NAME <> 'OfflinePatientRegistrationDraft' AND (to_jsonb(NEW)->>'doctorId')::uuid IS DISTINCT FROM source."doctorId" THEN
    RAISE EXCEPTION 'Offline payload doctor differs from its grant' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'OfflineConsultationHistory' THEN
    SELECT * INTO claim FROM "OfflineQueueClaim" WHERE "id" = NEW."claimId";
    IF NOT FOUND OR claim."grantId" <> action."grantId" OR NEW."clinicDate" <> source."clinicDate"
      OR action."capturedAt" < claim."acquiredAt" OR action."capturedAt" >= claim."expiresAt" THEN
      RAISE EXCEPTION 'Offline history claim provenance differs' USING ERRCODE = '23514';
    END IF;
    IF claim."releasedAt" IS NOT NULL AND action."capturedAt" >= claim."releasedAt" THEN
      RAISE EXCEPTION 'Offline history occurred after the claim ended' USING ERRCODE = '23514';
    END IF;
    FOR event IN SELECT value FROM jsonb_array_elements(NEW."events") LOOP
      sequence_number := sequence_number + 1;
      event_time := (event->>'occurredAt')::timestamptz AT TIME ZONE 'UTC';
      IF (event->>'sequence')::integer IS DISTINCT FROM sequence_number
        OR NOT (event ?& ARRAY['sequence', 'type', 'occurredAt'])
        OR (event->>'type') NOT IN ('REGISTERED', 'CALLED', 'SERVING', 'SKIPPED', 'FINISHED')
        OR event_time IS NULL OR event_time < claim."acquiredAt" OR event_time > action."capturedAt"
        OR (previous_time IS NOT NULL AND event_time < previous_time) THEN
        RAISE EXCEPTION 'Offline history event order or time is invalid' USING ERRCODE = '23514';
      END IF;
      previous_time := event_time;
    END LOOP;
  ELSIF TG_TABLE_NAME = 'OfflineBillDraft' THEN
    IF NEW."historyActionId" = action."actionId" THEN
      RAISE EXCEPTION 'Offline bill cannot depend on itself' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'OfflineCashCapture' THEN
    IF NEW."billActionId" = action."actionId" THEN
      RAISE EXCEPTION 'Offline cash cannot depend on itself' USING ERRCODE = '23514';
    END IF;
    IF NEW."collectedAt" < source."activatedAt" OR NEW."collectedAt" > action."capturedAt" THEN
      RAISE EXCEPTION 'Offline cash collection time differs from its capture window' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "OfflineRegistration_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflinePatientRegistrationDraft"
  FOR EACH ROW EXECUTE FUNCTION "offline_staging_guard"();
CREATE TRIGGER "OfflineHistory_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflineConsultationHistory"
  FOR EACH ROW EXECUTE FUNCTION "offline_staging_guard"();
CREATE TRIGGER "OfflineDiagnosis_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflineDiagnosisDraft"
  FOR EACH ROW EXECUTE FUNCTION "offline_staging_guard"();
CREATE TRIGGER "OfflineBill_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflineBillDraft"
  FOR EACH ROW EXECUTE FUNCTION "offline_staging_guard"();
CREATE TRIGGER "OfflineCash_guard" BEFORE INSERT OR UPDATE OR DELETE ON "OfflineCashCapture"
  FOR EACH ROW EXECUTE FUNCTION "offline_staging_guard"();

CREATE FUNCTION "offline_receipt_payload_required"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE action "OfflineActionReceipt";
BEGIN
  SELECT * INTO action FROM "OfflineActionReceipt" WHERE "id" = NEW."id";
  IF action."state" NOT IN ('APPLIED', 'RESOLVED') AND NOT (CASE action."kind"
    WHEN 'patient.registration' THEN EXISTS (SELECT 1 FROM "OfflinePatientRegistrationDraft" WHERE "receiptId" = action."id")
    WHEN 'queue.history' THEN EXISTS (SELECT 1 FROM "OfflineConsultationHistory" WHERE "receiptId" = action."id")
    WHEN 'diagnosis.draft' THEN EXISTS (SELECT 1 FROM "OfflineDiagnosisDraft" WHERE "receiptId" = action."id")
    WHEN 'bill.draft' THEN EXISTS (SELECT 1 FROM "OfflineBillDraft" WHERE "receiptId" = action."id")
    WHEN 'cash.capture' THEN EXISTS (SELECT 1 FROM "OfflineCashCapture" WHERE "receiptId" = action."id")
    ELSE false END) THEN
    RAISE EXCEPTION 'A received offline action requires its durable original payload' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER "OfflineReceipt_payload_required" AFTER INSERT OR UPDATE ON "OfflineActionReceipt"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "offline_receipt_payload_required"();

COMMIT;

BEGIN;
CREATE TABLE "OfflineHistoryDiagnosisNote" (
  "id" UUID NOT NULL,
  "submissionId" UUID NOT NULL,
  "historyReceiptId" UUID NOT NULL,
  "doctorId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "authorUserId" UUID NOT NULL,
  "baseHistoryPayloadHash" CHAR(64) NOT NULL,
  "diagnosis" VARCHAR(1000) NOT NULL,
  "consultedAt" TIMESTAMP(3) NOT NULL,
  "authoredAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
  CONSTRAINT "OfflineHistoryDiagnosisNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OfflineHistoryDiagnosisNote_historyReceiptId_fkey" FOREIGN KEY ("historyReceiptId") REFERENCES "OfflineConsultationHistory"("receiptId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineHistoryDiagnosisNote_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineHistoryDiagnosisNote_diagnosis_valid" CHECK (char_length(btrim("diagnosis")) BETWEEN 3 AND 1000),
  CONSTRAINT "OfflineHistoryDiagnosisNote_hash_valid" CHECK ("baseHistoryPayloadHash" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "OfflineHistoryDiagnosisNote_historyReceiptId_submissionId_key" ON "OfflineHistoryDiagnosisNote"("historyReceiptId", "submissionId");
CREATE INDEX "OfflineHistoryDiagnosisNote_doctorId_historyReceiptId_idx" ON "OfflineHistoryDiagnosisNote"("doctorId", "historyReceiptId");
CREATE FUNCTION "offline_history_diagnosis_note_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Doctor history notes are immutable' USING ERRCODE = '23514';
END $$;
CREATE TRIGGER "OfflineHistoryDiagnosisNote_preserve" BEFORE UPDATE OR DELETE ON "OfflineHistoryDiagnosisNote"
  FOR EACH ROW EXECUTE FUNCTION "offline_history_diagnosis_note_preserve"();
COMMIT;

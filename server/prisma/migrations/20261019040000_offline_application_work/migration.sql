BEGIN;
CREATE TABLE "OfflineApplicationWork" (
  "rootReceiptId" UUID NOT NULL,
  "receiptId" UUID NOT NULL,
  "wakeVersion" INTEGER NOT NULL DEFAULT 1,
  "processedVersion" INTEGER NOT NULL DEFAULT 0,
  "lastAttemptAt" TIMESTAMP(3),
  "relatedQueuedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
  CONSTRAINT "OfflineApplicationWork_pkey" PRIMARY KEY ("rootReceiptId", "receiptId"),
  CONSTRAINT "OfflineApplicationWork_rootReceiptId_fkey" FOREIGN KEY ("rootReceiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineApplicationWork_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OfflineActionReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineApplicationWork_valid" CHECK ("wakeVersion" > 0 AND "processedVersion" >= 0
    AND "processedVersion" <= "wakeVersion" AND ("lastAttemptAt" IS NULL OR "lastAttemptAt" >= "createdAt")
    AND "updatedAt" >= "createdAt")
);
CREATE INDEX "OfflineApplicationWork_rootReceiptId_processedVersion_wakeV_idx" ON "OfflineApplicationWork"("rootReceiptId", "processedVersion", "wakeVersion");
CREATE FUNCTION "offline_application_work_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Offline application cursors cannot be deleted' USING ERRCODE = '23514'; END IF;
  IF NEW."rootReceiptId" <> OLD."rootReceiptId" OR NEW."receiptId" <> OLD."receiptId"
      OR NEW."createdAt" <> OLD."createdAt" OR NEW."wakeVersion" < OLD."wakeVersion"
      OR NEW."processedVersion" < OLD."processedVersion" OR NEW."updatedAt" < OLD."updatedAt"
      OR (OLD."lastAttemptAt" IS NOT NULL AND (NEW."lastAttemptAt" IS NULL OR NEW."lastAttemptAt" < OLD."lastAttemptAt")) THEN
    RAISE EXCEPTION 'Offline application progress cannot be replaced' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineApplicationWork_preserve" BEFORE UPDATE OR DELETE ON "OfflineApplicationWork"
  FOR EACH ROW EXECUTE FUNCTION "offline_application_work_preserve"();
COMMIT;

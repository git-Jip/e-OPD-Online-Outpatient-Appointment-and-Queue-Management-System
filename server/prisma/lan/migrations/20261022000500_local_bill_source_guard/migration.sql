BEGIN;
-- Tighten the nullable pair without rewriting the earlier exercised migration.
ALTER TABLE "LocalBill" DROP CONSTRAINT "LocalBill_bounds";
ALTER TABLE "LocalBill" ADD CONSTRAINT "LocalBill_bounds" CHECK (
  version >= 0 AND "sourceCheckpoint" >= 0 AND status IN ('DRAFT','POSTED','CASH_RECORDED') AND
  (("canonicalPaymentId" IS NULL AND "canonicalBillRevision" IS NULL) OR
   ("canonicalPaymentId" IS NOT NULL AND "canonicalBillRevision" IS NOT NULL AND "canonicalBillRevision" >= 0))
);
COMMIT;

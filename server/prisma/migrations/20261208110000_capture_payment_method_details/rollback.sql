-- Revert application code while retaining recorded payment-method evidence.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "Payment" WHERE "paymongoPaymentMethodType" IS NOT NULL) THEN
    RAISE EXCEPTION 'Preserve recorded payment methods; revert application only.';
  END IF;
END $$;
ALTER TABLE "Payment" DROP COLUMN "paymongoPaymentMethodType";
COMMIT;

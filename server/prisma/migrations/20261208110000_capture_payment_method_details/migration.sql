BEGIN;
ALTER TABLE "Payment" ADD COLUMN "paymongoPaymentMethodType" VARCHAR(50);
-- QR Ph is already explicitly identified by the existing gateway provider.
-- Do not infer a wallet brand from the generic E_WALLET category.
UPDATE "Payment" SET "paymongoPaymentMethodType" = 'qrph'
WHERE "paymentProvider" = 'PayMongo QR Ph' AND "paymongoPaymentId" IS NOT NULL;
COMMIT;

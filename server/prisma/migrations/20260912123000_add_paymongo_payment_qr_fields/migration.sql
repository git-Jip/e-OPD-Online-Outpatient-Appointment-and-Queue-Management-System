ALTER TABLE "Payment"
ADD COLUMN "paymongoQrPaymentMethodId" VARCHAR(100),
ADD COLUMN "paymongoQrGeneratedAt" TIMESTAMP(3),
ADD COLUMN "paymongoQrExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Payment_paymongoQrPaymentMethodId_key"
ON "Payment"("paymongoQrPaymentMethodId");

CREATE INDEX "Payment_paymongoPaymentIntentId_idx"
ON "Payment"("paymongoPaymentIntentId");

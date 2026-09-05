ALTER TABLE "Payment"
ADD COLUMN "paymongoCheckoutSessionId" VARCHAR(100),
ADD COLUMN "paymongoCheckoutUrl" VARCHAR(1000),
ADD COLUMN "paymongoPaymentId" VARCHAR(100),
ADD COLUMN "paymongoPaymentIntentId" VARCHAR(100),
ADD COLUMN "paymongoStatus" VARCHAR(50),
ADD COLUMN "paymongoWebhookEventId" VARCHAR(100),
ADD COLUMN "paymongoCheckoutCreatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Payment_paymongoCheckoutSessionId_key" ON "Payment"("paymongoCheckoutSessionId");
CREATE UNIQUE INDEX "Payment_paymongoPaymentId_key" ON "Payment"("paymongoPaymentId");
CREATE UNIQUE INDEX "Payment_paymongoWebhookEventId_key" ON "Payment"("paymongoWebhookEventId");

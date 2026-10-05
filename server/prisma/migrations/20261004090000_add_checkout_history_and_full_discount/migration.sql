ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'FULL_DISCOUNT';

ALTER TABLE "Payment"
  ADD COLUMN "billRevision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "gatewayOperationToken" VARCHAR(100),
  ADD COLUMN "gatewayOperationKind" VARCHAR(30),
  ADD COLUMN "gatewayOperationStartedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Payment_gatewayOperationToken_key"
  ON "Payment"("gatewayOperationToken");

CREATE TABLE "PaymentCheckoutSession" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "paymentId" UUID NOT NULL,
  "expectedAmountCentavos" INTEGER,
  "expectedCurrency" VARCHAR(3),
  "billRevision" INTEGER,
  "idempotencyKey" VARCHAR(100),
  "gatewaySessionId" VARCHAR(100),
  "gatewayCheckoutUrl" VARCHAR(1000),
  "lifecycle" VARCHAR(30) NOT NULL DEFAULT 'PREPARING',
  "gatewayPaymentId" VARCHAR(100),
  "gatewayEventId" VARCHAR(100),
  "paidAmountCentavos" INTEGER,
  "paidCurrency" VARCHAR(3),
  "paidAt" TIMESTAMP(3),
  "reconciliationReason" VARCHAR(100),
  "reconciliationStatus" VARCHAR(20),
  "reviewNote" VARCHAR(1000),
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentCheckoutSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentCheckoutSession_idempotencyKey_key" ON "PaymentCheckoutSession"("idempotencyKey");
CREATE UNIQUE INDEX "PaymentCheckoutSession_gatewaySessionId_key" ON "PaymentCheckoutSession"("gatewaySessionId");
CREATE UNIQUE INDEX "PaymentCheckoutSession_gatewayPaymentId_key" ON "PaymentCheckoutSession"("gatewayPaymentId");
CREATE UNIQUE INDEX "PaymentCheckoutSession_gatewayEventId_key" ON "PaymentCheckoutSession"("gatewayEventId");
CREATE INDEX "PaymentCheckoutSession_paymentId_lifecycle_idx" ON "PaymentCheckoutSession"("paymentId", "lifecycle");
CREATE INDEX "PaymentCheckoutSession_reconciliationStatus_createdAt_idx" ON "PaymentCheckoutSession"("reconciliationStatus", "createdAt");
CREATE INDEX "PaymentCheckoutSession_reviewedById_idx" ON "PaymentCheckoutSession"("reviewedById");

ALTER TABLE "PaymentCheckoutSession"
  ADD CONSTRAINT "PaymentCheckoutSession_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentCheckoutSession"
  ADD CONSTRAINT "PaymentCheckoutSession_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing mutable checkout references have no provable original amount or
-- bill revision. Preserve their IDs and URLs, but never infer those values
-- from today's bill. Paid legacy rows require manual reconciliation.
INSERT INTO "PaymentCheckoutSession" (
  "paymentId", "gatewaySessionId", "gatewayCheckoutUrl", "lifecycle",
  "gatewayPaymentId", "gatewayEventId", "paidAt",
  "reconciliationReason", "reconciliationStatus"
)
SELECT
  "id", "paymongoCheckoutSessionId", "paymongoCheckoutUrl",
  CASE WHEN lower(coalesce("paymongoStatus", '')) = 'paid'
    THEN 'PAID_EXCEPTION' ELSE 'LEGACY_UNVERIFIED' END,
  "paymongoPaymentId", "paymongoWebhookEventId", "paidAt",
  CASE WHEN lower(coalesce("paymongoStatus", '')) = 'paid'
    THEN 'LEGACY_AMOUNT_UNKNOWN' ELSE NULL END,
  CASE WHEN lower(coalesce("paymongoStatus", '')) = 'paid'
    THEN 'PENDING' ELSE NULL END
FROM "Payment"
WHERE "paymongoCheckoutSessionId" IS NOT NULL
ON CONFLICT ("gatewaySessionId") DO NOTHING;

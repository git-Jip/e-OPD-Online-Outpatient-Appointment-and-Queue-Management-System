CREATE TABLE "PaymentLineItem" (
  "id" UUID NOT NULL,
  "paymentId" UUID NOT NULL,
  "label" VARCHAR(150) NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PaymentLineItem_pkey" PRIMARY KEY ("id")
);

INSERT INTO "PaymentLineItem" (
  "id",
  "paymentId",
  "label",
  "amount",
  "sortOrder",
  "createdAt"
)
SELECT
  gen_random_uuid(),
  "Payment"."id",
  COALESCE("ServicePriceRule"."name", 'Manual charge'),
  "Payment"."subtotal",
  0,
  "Payment"."createdAt"
FROM "Payment"
LEFT JOIN "ServicePriceRule"
  ON "ServicePriceRule"."id" = "Payment"."servicePriceRuleId";

CREATE INDEX "PaymentLineItem_paymentId_sortOrder_idx"
ON "PaymentLineItem"("paymentId", "sortOrder");

ALTER TABLE "PaymentLineItem"
ADD CONSTRAINT "PaymentLineItem_paymentId_fkey"
FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "ServicePriceRule_isActive_effectiveFrom_effectiveUntil_idx";

ALTER TABLE "ServicePriceRule"
DROP COLUMN "effectiveFrom",
DROP COLUMN "effectiveUntil";

CREATE INDEX "ServicePriceRule_isActive_idx" ON "ServicePriceRule"("isActive");

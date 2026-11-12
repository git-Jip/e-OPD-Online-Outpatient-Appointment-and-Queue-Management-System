BEGIN;

ALTER TABLE "DiscountRule" ADD COLUMN "doctorId" UUID;
ALTER TABLE "PaymentDiscount" ADD COLUMN "ruleName" VARCHAR(150);

ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_doctorId_fkey"
  FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "DiscountRule_doctorId_isActive_idx" ON "DiscountRule"("doctorId", "isActive");

-- Removed rules can share a name with a new rule without losing their bill references.
CREATE UNIQUE INDEX "DiscountRule_doctorId_active_name_key"
  ON "DiscountRule"("doctorId", lower("name"))
  WHERE "doctorId" IS NOT NULL AND "isActive";

COMMIT;

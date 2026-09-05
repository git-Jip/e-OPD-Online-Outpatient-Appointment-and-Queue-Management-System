ALTER TABLE "Payment"
ADD COLUMN "isPosted" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Payment"
SET "isPosted" = true
WHERE "recordedById" IS NOT NULL;

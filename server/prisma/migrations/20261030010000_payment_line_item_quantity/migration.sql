-- Preserve all existing line totals; an existing item represents one unit.
ALTER TABLE "PaymentLineItem"
ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "PaymentLineItem"
ADD CONSTRAINT "PaymentLineItem_quantity_check" CHECK ("quantity" BETWEEN 1 AND 999);

-- Rollback after reverting quantity-aware writers:
-- ALTER TABLE "PaymentLineItem" DROP COLUMN "quantity";

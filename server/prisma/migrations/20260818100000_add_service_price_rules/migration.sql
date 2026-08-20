-- Add service price rules managed by administrators.
CREATE TABLE "ServicePriceRule" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "amount" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" DATE,
    "effectiveUntil" DATE,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServicePriceRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ServicePriceRule_code_key" ON "ServicePriceRule"("code");
CREATE INDEX "ServicePriceRule_isActive_effectiveFrom_effectiveUntil_idx" ON "ServicePriceRule"("isActive", "effectiveFrom", "effectiveUntil");

ALTER TABLE "ServicePriceRule"
ADD CONSTRAINT "ServicePriceRule_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ServicePriceRule"
ADD CONSTRAINT "ServicePriceRule_updatedById_fkey"
FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Track who recorded an appointment charge and which service price rule was applied.
ALTER TABLE "Payment"
ADD COLUMN "servicePriceRuleId" UUID,
ADD COLUMN "recordedById" UUID;

CREATE INDEX "Payment_servicePriceRuleId_idx" ON "Payment"("servicePriceRuleId");
CREATE INDEX "Payment_recordedById_idx" ON "Payment"("recordedById");

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_servicePriceRuleId_fkey"
FOREIGN KEY ("servicePriceRuleId") REFERENCES "ServicePriceRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_recordedById_fkey"
FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Give administrators explicit ownership of central pricing setup.
INSERT INTO "Permission" ("id", "code", "name", "description", "createdAt", "updatedAt")
VALUES (
  gen_random_uuid(),
  'MANAGE_PRICE_RULES',
  'Manage price rules',
  'Create and update centralized OPD service price rules.',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO UPDATE
SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "RolePermission" ("roleId", "permissionId", "grantedById", "grantedAt")
SELECT role_record."id", permission_record."id", NULL, CURRENT_TIMESTAMP
FROM "Role" role_record
JOIN "Permission" permission_record ON permission_record."code" = 'MANAGE_PRICE_RULES'
WHERE role_record."code" = 'ADMIN'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

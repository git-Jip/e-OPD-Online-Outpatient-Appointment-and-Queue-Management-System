-- Keep ServicePriceRule unchanged for doctorless requests and older app versions.
CREATE TABLE "DoctorServicePriceRule" (
    "id" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "amount" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DoctorServicePriceRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DoctorServicePriceRule_doctorId_code_key" ON "DoctorServicePriceRule"("doctorId", "code");
CREATE INDEX "DoctorServicePriceRule_doctorId_isActive_idx" ON "DoctorServicePriceRule"("doctorId", "isActive");
ALTER TABLE "DoctorServicePriceRule" ADD CONSTRAINT "DoctorServicePriceRule_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DoctorServicePriceRule" ADD CONSTRAINT "DoctorServicePriceRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DoctorServicePriceRule" ADD CONSTRAINT "DoctorServicePriceRule_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Payment" ADD COLUMN "doctorServicePriceRuleId" UUID;
CREATE INDEX "Payment_doctorServicePriceRuleId_idx" ON "Payment"("doctorServicePriceRuleId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_doctorServicePriceRuleId_fkey" FOREIGN KEY ("doctorServicePriceRuleId") REFERENCES "DoctorServicePriceRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "DoctorServicePriceRule" ("id", "doctorId", "code", "name", "description", "amount", "isActive", "createdById", "updatedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), doctor."id", rule."code", rule."name", rule."description", rule."amount", rule."isActive", rule."createdById", rule."updatedById", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "DoctorProfile" doctor CROSS JOIN "ServicePriceRule" rule
ON CONFLICT ("doctorId", "code") DO NOTHING;

-- Access changes are applied with the API release. The old global prices and
-- historical Payment values are retained for a reversible application rollback.
INSERT INTO "RolePermission" ("roleId", "permissionId", "grantedById", "grantedAt")
SELECT role."id", permission."id", NULL, CURRENT_TIMESTAMP
FROM "Role" role JOIN "Permission" permission ON permission."code" = 'MANAGE_PRICE_RULES'
WHERE role."code" = 'DOCTOR_SECRETARY'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

DELETE FROM "RolePermission"
WHERE "permissionId" = (SELECT "id" FROM "Permission" WHERE "code" = 'MANAGE_PRICE_RULES')
  AND "roleId" IN (SELECT "id" FROM "Role" WHERE "code" <> 'DOCTOR_SECRETARY');

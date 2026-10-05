ALTER TYPE "RoleCode" ADD VALUE 'DOCTOR_SECRETARY';

CREATE TABLE "DoctorSecretaryProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "assignedDoctorId" UUID NOT NULL,
    "employeeNumber" VARCHAR(50) NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "middleName" VARCHAR(100),
    "lastName" VARCHAR(100) NOT NULL,
    "suffix" VARCHAR(20),
    "contactNumber" VARCHAR(30) NOT NULL,
    "position" VARCHAR(100) NOT NULL DEFAULT 'Doctor Secretary',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DoctorSecretaryProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DoctorSecretaryProfile_userId_key" ON "DoctorSecretaryProfile"("userId");
CREATE UNIQUE INDEX "DoctorSecretaryProfile_employeeNumber_key" ON "DoctorSecretaryProfile"("employeeNumber");
CREATE UNIQUE INDEX "DoctorSecretaryProfile_contactNumber_key" ON "DoctorSecretaryProfile"("contactNumber");
CREATE INDEX "DoctorSecretaryProfile_assignedDoctorId_isActive_idx" ON "DoctorSecretaryProfile"("assignedDoctorId", "isActive");
CREATE INDEX "DoctorSecretaryProfile_lastName_firstName_idx" ON "DoctorSecretaryProfile"("lastName", "firstName");

ALTER TABLE "DoctorSecretaryProfile"
ADD CONSTRAINT "DoctorSecretaryProfile_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DoctorSecretaryProfile"
ADD CONSTRAINT "DoctorSecretaryProfile_assignedDoctorId_fkey"
FOREIGN KEY ("assignedDoctorId") REFERENCES "DoctorProfile"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Role" ("id", "code", "name", "isActive", "createdAt", "updatedAt")
VALUES (gen_random_uuid(), 'DOCTOR_SECRETARY', 'Doctor Secretary', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE
SET "name" = EXCLUDED."name", "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP;

INSERT INTO "RolePermission" ("roleId", "permissionId", "grantedById", "grantedAt")
SELECT role_record."id", permission_record."id", NULL, CURRENT_TIMESTAMP
FROM "Role" role_record
JOIN "Permission" permission_record ON permission_record."code" = 'DOCTOR_MODULE_ACCESS'
WHERE role_record."code" = 'DOCTOR_SECRETARY'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

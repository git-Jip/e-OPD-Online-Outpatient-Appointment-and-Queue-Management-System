-- Preserve existing administrator role assignments while aligning the role name.
ALTER TYPE "RoleCode" RENAME VALUE 'ADMINISTRATOR' TO 'ADMIN';

CREATE TABLE "Administrator" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "employeeNumber" VARCHAR(50) NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "middleName" VARCHAR(100),
    "lastName" VARCHAR(100) NOT NULL,
    "suffix" VARCHAR(20),
    "contactNumber" VARCHAR(30) NOT NULL,
    "position" VARCHAR(100) NOT NULL DEFAULT 'System Administrator',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Administrator_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Administrator_userId_key" ON "Administrator"("userId");
CREATE UNIQUE INDEX "Administrator_employeeNumber_key" ON "Administrator"("employeeNumber");
CREATE UNIQUE INDEX "Administrator_contactNumber_key" ON "Administrator"("contactNumber");
CREATE INDEX "Administrator_lastName_firstName_idx" ON "Administrator"("lastName", "firstName");

ALTER TABLE "Administrator"
ADD CONSTRAINT "Administrator_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

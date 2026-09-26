-- CreateEnum
CREATE TYPE "AccountOrigin" AS ENUM ('SELF_SIGNUP', 'STAFF_REGISTERED');

-- CreateEnum
CREATE TYPE "PatientRecordClaimStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "PatientMatchReason" AS ENUM ('PHONE', 'NAME_DOB', 'PHONE_AND_NAME_DOB');

-- DropIndex
DROP INDEX "PatientProfile_contactNumber_key";

-- AlterTable
ALTER TABLE "PatientProfile" ADD COLUMN     "contactNumberNormalized" VARCHAR(10);

-- Backfill: collapse every stored number to its last 10 digits so records
-- written as 09171234567 and +639171234567 match each other. Runs before the
-- index below is built.
UPDATE "PatientProfile"
SET "contactNumberNormalized" = right(regexp_replace("contactNumber", 'D', '', 'g'), 10)
WHERE length(regexp_replace("contactNumber", 'D', '', 'g')) >= 10;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accountOrigin" "AccountOrigin" NOT NULL DEFAULT 'SELF_SIGNUP',
ADD COLUMN     "claimedAt" TIMESTAMP(3);

-- Backfill: counter-created shells were only ever identifiable by their
-- synthetic email. This is the last time that heuristic is used -- from here on
-- "accountOrigin" is the marker.
UPDATE "User"
SET "accountOrigin" = 'STAFF_REGISTERED'
WHERE "email" LIKE 'walkin.%@local.eopd';

-- CreateTable
CREATE TABLE "PatientRecordClaim" (
    "id" UUID NOT NULL,
    "claimantUserId" UUID NOT NULL,
    "targetPatientId" UUID NOT NULL,
    "status" "PatientRecordClaimStatus" NOT NULL DEFAULT 'PENDING',
    "matchReason" "PatientMatchReason" NOT NULL,
    "submittedFullName" VARCHAR(255) NOT NULL,
    "submittedContactNumber" VARCHAR(30) NOT NULL,
    "submittedDateOfBirth" DATE NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" VARCHAR(500),
    "resolvedAt" TIMESTAMP(3),
    "previousPatientUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PatientRecordClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PatientRecordClaim_status_submittedAt_idx" ON "PatientRecordClaim"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "PatientRecordClaim_targetPatientId_status_idx" ON "PatientRecordClaim"("targetPatientId", "status");

-- CreateIndex
CREATE INDEX "PatientRecordClaim_reviewedById_idx" ON "PatientRecordClaim"("reviewedById");

-- CreateIndex
CREATE UNIQUE INDEX "PatientRecordClaim_claimantUserId_targetPatientId_key" ON "PatientRecordClaim"("claimantUserId", "targetPatientId");

-- CreateIndex
CREATE INDEX "PatientProfile_contactNumber_idx" ON "PatientProfile"("contactNumber");

-- CreateIndex
CREATE INDEX "PatientProfile_contactNumberNormalized_idx" ON "PatientProfile"("contactNumberNormalized");

-- CreateIndex
CREATE INDEX "User_accountOrigin_firebaseUid_idx" ON "User"("accountOrigin", "firebaseUid");

-- AddForeignKey
ALTER TABLE "PatientRecordClaim" ADD CONSTRAINT "PatientRecordClaim_claimantUserId_fkey" FOREIGN KEY ("claimantUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientRecordClaim" ADD CONSTRAINT "PatientRecordClaim_targetPatientId_fkey" FOREIGN KEY ("targetPatientId") REFERENCES "PatientProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientRecordClaim" ADD CONSTRAINT "PatientRecordClaim_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

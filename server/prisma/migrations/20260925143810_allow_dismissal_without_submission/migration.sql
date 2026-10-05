-- AlterTable
ALTER TABLE "PatientRecordClaim" ALTER COLUMN "matchReason" DROP NOT NULL,
ALTER COLUMN "submittedFullName" DROP NOT NULL,
ALTER COLUMN "submittedContactNumber" DROP NOT NULL,
ALTER COLUMN "submittedDateOfBirth" DROP NOT NULL;

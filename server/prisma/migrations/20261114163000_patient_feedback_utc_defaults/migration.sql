-- Application DateTime values use UTC even when PostgreSQL's session does not.
ALTER TABLE "PatientFeedbackPolicy" ALTER COLUMN "activatedAt" SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE "PatientFeedback" ALTER COLUMN "createdAt" SET DEFAULT (now() AT TIME ZONE 'UTC');
UPDATE "PatientFeedbackPolicy" SET "activatedAt" = (now() AT TIME ZONE 'UTC')
WHERE "activatedAt" > (now() AT TIME ZONE 'UTC');

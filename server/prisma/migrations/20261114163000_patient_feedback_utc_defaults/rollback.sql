-- Reverting these defaults reintroduces session-timezone-dependent timestamps.
-- Existing feedback and invitation timestamps remain intact.
ALTER TABLE "PatientFeedbackPolicy" ALTER COLUMN "activatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PatientFeedback" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- Preserve every response when reverting to the previous publication rule.
-- Entries that lack the historical checkbox must leave public view first.
UPDATE "PatientFeedback" SET "status" = 'HIDDEN', "revision" = "revision" + 1,
  "updatedAt" = (now() AT TIME ZONE 'UTC')
WHERE "status" = 'PUBLISHED' AND "publicationConsent" = false;
ALTER TABLE "PatientFeedback" ADD CONSTRAINT "PatientFeedback_publication_consent_check"
  CHECK ("status" <> 'PUBLISHED' OR "publicationConsent" = true);

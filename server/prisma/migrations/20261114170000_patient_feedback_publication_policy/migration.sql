-- Keep historical choices and submitted feedback intact. Publication is now
-- controlled by the administrator's review status, without a patient checkbox.
ALTER TABLE "PatientFeedback" DROP CONSTRAINT "PatientFeedback_publication_consent_check";

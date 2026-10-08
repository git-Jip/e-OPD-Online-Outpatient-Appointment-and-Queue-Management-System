-- First deploy application code that neither issues nor redeems
-- registration-scoped pairings. Keep these columns and rows by default.
-- Destructive removal needs separate authorization and a preserved copy of
-- registration-scoped pairing/audit provenance.
DROP INDEX IF EXISTS "PatientAccountPairing_registrationAppointmentId_idx";
ALTER TABLE "PatientAccountPairing"
  DROP CONSTRAINT IF EXISTS "PatientAccountPairing_registrationAppointmentId_fkey",
  DROP CONSTRAINT IF EXISTS "PatientAccountPairing_registration_scope_check",
  DROP COLUMN IF EXISTS "registrationAppointmentId",
  DROP COLUMN IF EXISTS "automaticUntil";

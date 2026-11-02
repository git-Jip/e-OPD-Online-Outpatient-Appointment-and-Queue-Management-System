-- Keep the exact consented registration destination available after a failed
-- invitation attempt. Unknown historical destinations must not be inferred.
ALTER TABLE "Appointment" ADD COLUMN "patientInvitationEmail" VARCHAR(255);

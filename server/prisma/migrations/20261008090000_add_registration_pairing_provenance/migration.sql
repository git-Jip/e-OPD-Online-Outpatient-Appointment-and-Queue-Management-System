ALTER TABLE "PatientAccountPairing"
  ADD COLUMN "registrationAppointmentId" UUID,
  ADD COLUMN "automaticUntil" TIMESTAMP(3);

ALTER TABLE "PatientAccountPairing"
  ADD CONSTRAINT "PatientAccountPairing_registration_scope_check"
  CHECK (
    ("registrationAppointmentId" IS NULL AND "automaticUntil" IS NULL)
    OR ("registrationAppointmentId" IS NOT NULL AND "automaticUntil" IS NOT NULL
        AND "automaticUntil" > "createdAt")
  );

ALTER TABLE "PatientAccountPairing"
  ADD CONSTRAINT "PatientAccountPairing_registrationAppointmentId_fkey"
  FOREIGN KEY ("registrationAppointmentId") REFERENCES "Appointment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "PatientAccountPairing_registrationAppointmentId_idx"
  ON "PatientAccountPairing"("registrationAppointmentId");

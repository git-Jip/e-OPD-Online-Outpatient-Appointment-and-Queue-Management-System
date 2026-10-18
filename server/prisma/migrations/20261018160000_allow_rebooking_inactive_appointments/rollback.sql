-- Application rollback can keep the partial index: existing readers and
-- writers are compatible. This optional database rollback refuses to run if
-- rebookings have created repeated historical times. Never delete those visits.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS "Appointment_patientId_doctorId_appointmentDate_startTime_key"
ON "Appointment" ("patientId", "doctorId", "appointmentDate", "startTime");

DROP INDEX IF EXISTS "Appointment_active_patient_doctor_date_time_key";

COMMIT;

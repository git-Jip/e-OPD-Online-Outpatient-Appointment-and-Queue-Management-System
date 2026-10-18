BEGIN;

-- Build the narrower protection before removing the old rule. No visit,
-- cancellation, queue, payment, priority ID, or audit history is changed.
CREATE UNIQUE INDEX IF NOT EXISTS "Appointment_active_patient_doctor_date_time_key"
ON "Appointment" ("patientId", "doctorId", "appointmentDate", "startTime")
WHERE "status" NOT IN ('CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED');

DROP INDEX IF EXISTS "Appointment_patientId_doctorId_appointmentDate_startTime_key";

COMMIT;

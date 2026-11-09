BEGIN;

-- A doctor's three 100-character name fields and 20-character suffix must fit.
ALTER TABLE "PatientProfile" ALTER COLUMN "previousHospitalDoctor" TYPE VARCHAR(350);

-- Include only the patient's own record and records connected through verified
-- counter access. Demographic matches and pending requests grant no ownership.
WITH record_owners AS (
  SELECT "id" AS "recordId", "id" AS "patientId" FROM "PatientProfile"
  UNION ALL
  SELECT access."patientId", patient."id"
  FROM "PatientRecordAccess" access
  JOIN "PatientProfile" patient ON patient."userId" = access."userId"
), latest_visit AS (
  SELECT DISTINCT ON (owner."patientId")
    owner."patientId", appointment."appointmentDate",
    CONCAT_WS(' ', NULLIF(BTRIM(doctor."firstName"), ''),
      NULLIF(BTRIM(doctor."middleName"), ''), NULLIF(BTRIM(doctor."lastName"), ''),
      NULLIF(BTRIM(doctor."suffix"), '')) AS "doctorName"
  FROM record_owners owner
  JOIN "Appointment" appointment ON appointment."patientId" = owner."recordId"
  JOIN "DoctorProfile" doctor ON doctor."id" = appointment."doctorId"
  WHERE appointment."status" = 'COMPLETED'
  ORDER BY owner."patientId", appointment."appointmentDate" DESC,
    appointment."startTime" DESC, appointment."id" DESC
)
UPDATE "PatientProfile" patient
SET "isExistingHospitalPatient" = TRUE,
    "lastHospitalVisitDate" = visit."appointmentDate",
    "previousHospitalDoctor" = visit."doctorName",
    "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM latest_visit visit
WHERE patient."id" = visit."patientId"
  AND (patient."isExistingHospitalPatient" IS DISTINCT FROM TRUE
    OR patient."lastHospitalVisitDate" IS DISTINCT FROM visit."appointmentDate"
    OR patient."previousHospitalDoctor" IS DISTINCT FROM visit."doctorName");

COMMIT;

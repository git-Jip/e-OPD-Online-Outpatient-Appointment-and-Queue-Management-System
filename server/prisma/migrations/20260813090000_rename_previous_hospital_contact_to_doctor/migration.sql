ALTER TABLE "PatientProfile"
RENAME COLUMN "previousHospitalContactNumber" TO "previousHospitalDoctor";

ALTER TABLE "PatientProfile"
ALTER COLUMN "previousHospitalDoctor" TYPE VARCHAR(100);

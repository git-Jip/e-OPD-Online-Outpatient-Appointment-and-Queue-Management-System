ALTER TABLE "PatientProfile"
ADD COLUMN "isExistingHospitalPatient" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "hospitalPatientNumber" VARCHAR(50),
ADD COLUMN "lastHospitalVisitDate" DATE,
ADD COLUMN "previousHospitalContactNumber" VARCHAR(30);

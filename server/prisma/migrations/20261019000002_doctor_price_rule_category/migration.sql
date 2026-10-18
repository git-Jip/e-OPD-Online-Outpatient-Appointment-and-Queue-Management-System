ALTER TABLE "DoctorServicePriceRule" ADD COLUMN "category" VARCHAR(32);

UPDATE "DoctorServicePriceRule"
SET "category" = CASE
  WHEN left("code", length('REQUEST_')) = 'REQUEST_'
    OR left("code", length('MEDICAL_REQUEST')) = 'MEDICAL_REQUEST'
    THEN 'MEDICAL_REQUEST'
  WHEN left("code", length('OPD_')) = 'OPD_'
    THEN 'APPOINTMENT'
  ELSE NULL
END;

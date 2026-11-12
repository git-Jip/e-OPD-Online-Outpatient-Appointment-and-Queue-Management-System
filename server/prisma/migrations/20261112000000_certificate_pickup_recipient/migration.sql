BEGIN;

ALTER TABLE "MedicalCertificate"
  ADD COLUMN "recipientName" VARCHAR(100),
  ALTER COLUMN "patientId" DROP NOT NULL,
  ADD CONSTRAINT "MedicalCertificate_recipient_check" CHECK (
    ("patientId" IS NOT NULL AND "recipientName" IS NULL) OR
    ("patientId" IS NULL AND "recipientName" IS NOT NULL AND "recipientName" ~ '[^[:space:]]'
      AND "deliveryMethod" = 'HOSPITAL_PICKUP' AND "appointmentId" IS NULL)
  );

ALTER TABLE "MedicalRequest"
  ADD COLUMN "recipientName" VARCHAR(100),
  ALTER COLUMN "patientId" DROP NOT NULL,
  ADD CONSTRAINT "MedicalRequest_recipient_check" CHECK (
    ("patientId" IS NOT NULL AND "recipientName" IS NULL) OR
    ("patientId" IS NULL AND "recipientName" IS NOT NULL AND "recipientName" ~ '[^[:space:]]'
      AND "requestType" = 'MEDICAL_CERTIFICATE' AND "deliveryMethod" = 'HOSPITAL_PICKUP'
      AND "isDoctorCreated" AND "doctorId" IS NOT NULL AND "appointmentId" IS NULL)
  );

COMMIT;

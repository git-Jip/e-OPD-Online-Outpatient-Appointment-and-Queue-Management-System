ALTER TABLE "MedicalRequest"
ADD COLUMN "approvedByDoctorId" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3);

ALTER TABLE "Notification"
ADD COLUMN "medicalRequestId" UUID;

ALTER TABLE "Payment"
ALTER COLUMN "appointmentId" DROP NOT NULL,
ADD COLUMN "medicalRequestId" UUID;

CREATE UNIQUE INDEX "Payment_medicalRequestId_key"
ON "Payment"("medicalRequestId");

CREATE INDEX "MedicalRequest_approvedByDoctorId_idx"
ON "MedicalRequest"("approvedByDoctorId");

CREATE INDEX "Notification_medicalRequestId_idx"
ON "Notification"("medicalRequestId");

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_approvedByDoctorId_fkey"
FOREIGN KEY ("approvedByDoctorId") REFERENCES "DoctorProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Notification"
ADD CONSTRAINT "Notification_medicalRequestId_fkey"
FOREIGN KEY ("medicalRequestId") REFERENCES "MedicalRequest"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_medicalRequestId_fkey"
FOREIGN KEY ("medicalRequestId") REFERENCES "MedicalRequest"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_single_source_check"
CHECK (
  (CASE WHEN "appointmentId" IS NULL THEN 0 ELSE 1 END) +
  (CASE WHEN "medicalRequestId" IS NULL THEN 0 ELSE 1 END) = 1
);

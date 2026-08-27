ALTER TYPE "AppointmentStatus" ADD VALUE 'REJECTED';

ALTER TABLE "Appointment"
  ADD COLUMN "reviewedById" UUID,
  ADD COLUMN "rejectionReason" VARCHAR(500),
  ADD COLUMN "reviewedAt" TIMESTAMP(3);

CREATE INDEX "Appointment_reviewedById_idx" ON "Appointment"("reviewedById");

ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

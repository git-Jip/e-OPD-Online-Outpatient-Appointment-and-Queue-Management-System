CREATE TYPE "DoctorBookingMode" AS ENUM ('BY_SCHEDULE', 'BY_APPOINTMENT');

ALTER TABLE "DoctorProfile"
ADD COLUMN "bookingMode" "DoctorBookingMode" NOT NULL DEFAULT 'BY_SCHEDULE';

DROP INDEX IF EXISTS "DoctorProfile_specialization_isAcceptingAppointments_idx";

CREATE INDEX "DoctorProfile_specialization_isAcceptingAppointments_bookingMode_idx"
ON "DoctorProfile"("specialization", "isAcceptingAppointments", "bookingMode");

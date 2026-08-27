CREATE TYPE "AppointmentBookingPath" AS ENUM ('SCHEDULE', 'APPOINTMENT');

ALTER TABLE "Appointment"
ADD COLUMN "bookingPath" "AppointmentBookingPath" NOT NULL DEFAULT 'APPOINTMENT';

UPDATE "Appointment"
SET "bookingPath" = 'SCHEDULE'
WHERE "scheduleId" IS NOT NULL;

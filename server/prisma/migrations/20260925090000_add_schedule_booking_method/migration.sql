-- Booking method moves from a doctor-wide setting to a per-window refinement, so
-- a doctor can run Tuesday as a clinic list and Thursday as request-only.
-- Doctor."bookingMode" stays as the master envelope: a method is offered only
-- when the doctor mode allows it AND an active window that day allows it.
CREATE TYPE "ScheduleBookingMethod" AS ENUM ('SCHEDULE', 'APPOINTMENT', 'BOTH');

ALTER TABLE "DoctorSchedule"
  ADD COLUMN "bookingMethod" "ScheduleBookingMethod" NOT NULL DEFAULT 'SCHEDULE';

-- Existing rows inherit their doctor's mode so behaviour is unchanged on deploy.
UPDATE "DoctorSchedule" s
SET "bookingMethod" = CASE d."bookingMode"
    WHEN 'BY_APPOINTMENT' THEN 'APPOINTMENT'::"ScheduleBookingMethod"
    WHEN 'BOTH' THEN 'BOTH'::"ScheduleBookingMethod"
    ELSE 'SCHEDULE'::"ScheduleBookingMethod"
  END
FROM "DoctorProfile" d
WHERE d."id" = s."doctorId";

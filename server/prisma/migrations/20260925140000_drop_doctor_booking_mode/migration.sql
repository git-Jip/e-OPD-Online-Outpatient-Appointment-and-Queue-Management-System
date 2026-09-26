-- Booking capability now lives only on DoctorSchedule."bookingMethod", which the
-- previous migration already backfilled from this column, so no information is
-- lost for any doctor who has windows. A doctor with no windows accepts nothing
-- either way. "isAcceptingAppointments" remains the doctor-wide kill switch.
--
-- Dropping the enum is irreversible.
DROP INDEX IF EXISTS "DoctorProfile_specialization_isAcceptingAppointments_bookin_idx";

ALTER TABLE "DoctorProfile" DROP COLUMN "bookingMode";

DROP TYPE "DoctorBookingMode";

CREATE INDEX "DoctorProfile_specialization_isAcceptingAppointments_idx"
  ON "DoctorProfile" ("specialization", "isAcceptingAppointments");

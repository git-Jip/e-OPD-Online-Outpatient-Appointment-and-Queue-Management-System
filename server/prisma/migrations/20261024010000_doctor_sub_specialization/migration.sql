-- Keep the parent specialty and every existing doctor unchanged.
-- Existing profiles receive NULL until a sub-specialization is selected.
ALTER TABLE "DoctorProfile" ADD COLUMN "subSpecialization" VARCHAR(150);

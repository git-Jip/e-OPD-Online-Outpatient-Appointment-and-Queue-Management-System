-- Consolidate obsolete pediatric specialty labels without changing profiles,
-- doctor IDs, schedules, appointments, or other relationships.
UPDATE "DoctorProfile"
SET "specialization" = 'PEDIATRICIAN', "updatedAt" = CURRENT_TIMESTAMP
WHERE LOWER(BTRIM("specialization")) IN ('pedia', 'pedialogist', 'pediologist');

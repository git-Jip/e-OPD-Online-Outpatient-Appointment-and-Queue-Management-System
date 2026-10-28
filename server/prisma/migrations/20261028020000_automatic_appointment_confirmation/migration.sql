BEGIN;

ALTER TABLE "Appointment" ALTER COLUMN "status" SET DEFAULT 'CONFIRMED';

-- Keep past outcomes and all appointment identities, slots, and relations.
-- Audit the previous values so an untouched backfill can be reversed safely.
WITH previous AS MATERIALIZED (
  SELECT "id", "status", "confirmedAt", "updatedAt"
  FROM "Appointment"
  WHERE "status" = 'PENDING' AND "bookingPath" = 'APPOINTMENT'
    AND "appointmentDate" >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date
  FOR UPDATE
), confirmed AS (
  UPDATE "Appointment" AS appointment
  SET "status" = 'CONFIRMED', "confirmedAt" = COALESCE(appointment."confirmedAt", CURRENT_TIMESTAMP),
      "updatedAt" = CURRENT_TIMESTAMP
  FROM previous WHERE appointment."id" = previous."id"
  RETURNING appointment.*
), audited AS (
  INSERT INTO "AuditLog" ("id", "action", "entityType", "entityId", "oldValues", "newValues")
  SELECT gen_random_uuid(), 'APPOINTMENT_AUTO_CONFIRMED', 'APPOINTMENT', confirmed."id"::text,
    jsonb_build_object('status', previous."status", 'confirmedAt', previous."confirmedAt", 'updatedAt', previous."updatedAt"),
    jsonb_build_object('status', confirmed."status", 'updatedAt', confirmed."updatedAt", 'migration', '20261028020000_automatic_appointment_confirmation')
  FROM confirmed JOIN previous ON previous."id" = confirmed."id"
)
INSERT INTO "Notification" ("id", "userId", "appointmentId", "type", "channel", "status", "title", "message", "sentAt", "deduplicationKey")
SELECT gen_random_uuid(), patient."userId", confirmed."id", 'APPOINTMENT_CONFIRMATION'::"NotificationType", 'IN_APP'::"NotificationChannel", 'SENT'::"NotificationStatus",
  'Appointment confirmed', 'Your appointment for ' || confirmed."appointmentDate"::text || ' at ' || confirmed."startTime" || ' is confirmed. Check in at the clinic to receive your queue number.',
  CURRENT_TIMESTAMP, 'auto-confirm:' || confirmed."id"::text || ':' || patient."userId"::text
FROM confirmed JOIN "PatientProfile" AS patient ON patient."id" = confirmed."patientId"
UNION ALL
SELECT gen_random_uuid(), secretary."userId", confirmed."id", 'GENERAL'::"NotificationType", 'IN_APP'::"NotificationChannel", 'SENT'::"NotificationStatus",
  'Appointment confirmed', 'An existing appointment for ' || confirmed."appointmentDate"::text || ' at ' || confirmed."startTime" || ' is now confirmed. View it on the Appointments page.',
  CURRENT_TIMESTAMP, 'auto-confirm:' || confirmed."id"::text || ':' || secretary."userId"::text
FROM confirmed JOIN "DoctorSecretaryProfile" AS secretary ON secretary."assignedDoctorId" = confirmed."doctorId" AND secretary."isActive"
JOIN "User" AS account ON account."id" = secretary."userId" AND account."status" = 'ACTIVE' AND account."deletedAt" IS NULL
JOIN "Role" AS role ON role."id" = account."roleId" AND role."code" = 'DOCTOR_SECRETARY' AND role."isActive"
ON CONFLICT ("deduplicationKey") DO NOTHING;

COMMIT;

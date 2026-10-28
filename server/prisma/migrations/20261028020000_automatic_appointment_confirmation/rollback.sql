BEGIN;
ALTER TABLE "Appointment" ALTER COLUMN "status" SET DEFAULT 'PENDING';
-- Only reverse backfilled records that have not changed since confirmation.
-- New bookings, cancellations, check-ins and consultations remain untouched.
WITH restored AS (
  UPDATE "Appointment" AS appointment
  SET "status" = 'PENDING', "confirmedAt" = (audit."oldValues"->>'confirmedAt')::timestamp,
      "updatedAt" = (audit."oldValues"->>'updatedAt')::timestamp
  FROM "AuditLog" AS audit
  WHERE audit."action" = 'APPOINTMENT_AUTO_CONFIRMED'
    AND audit."newValues"->>'migration' = '20261028020000_automatic_appointment_confirmation'
    AND appointment."id"::text = audit."entityId" AND appointment."status" = 'CONFIRMED'
    AND appointment."updatedAt" = (audit."newValues"->>'updatedAt')::timestamp
  RETURNING appointment."id"
)
DELETE FROM "Notification" AS notice USING restored
WHERE notice."appointmentId" = restored."id"
  AND notice."deduplicationKey" LIKE 'auto-confirm:' || restored."id"::text || ':%';
COMMIT;

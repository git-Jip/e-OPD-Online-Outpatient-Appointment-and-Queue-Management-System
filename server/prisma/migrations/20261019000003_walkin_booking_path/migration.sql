-- Earlier counter walk-ins were always placed in the schedule lane even though
-- their bookingPath carried the Appointment default. Preserve that routing
-- when new counter appointment requests begin using bookingPath explicitly.
UPDATE "Appointment"
SET "bookingPath" = 'SCHEDULE'
WHERE "source" = 'WALK_IN'
  AND "bookingPath" = 'APPOINTMENT'
  AND "checkedInAt" IS NOT NULL
  AND "reviewedAt" IS NULL;

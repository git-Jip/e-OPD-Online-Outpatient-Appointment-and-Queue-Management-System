-- Keep the by-schedule priority turn across calls, refreshes and restarts.
ALTER TABLE "QueueSession"
ADD COLUMN "regularCallsSincePriority" INTEGER NOT NULL DEFAULT 0;

-- Preserve the current rotation for existing clinic sessions using their
-- recorded call times. Uncalled cancellations/skips and booked appointments
-- do not consume a by-schedule turn. Approval after a call is not retroactive.
WITH calls AS (
  SELECT
    q."queueSessionId" AS session_id,
    q.id,
    COALESCE(q."calledAt", q."serviceStartedAt", q."completedAt") AS call_time,
    COALESCE(
      p.status = 'APPROVED' AND (
        p."verifiedAt" IS NULL OR
        p."verifiedAt" <= COALESCE(q."calledAt", q."serviceStartedAt", q."completedAt")
      ), false
    ) AS is_priority
  FROM "QueueEntry" q
  LEFT JOIN "Appointment" a ON a.id = q."appointmentId"
  LEFT JOIN "PriorityRequest" p ON p."queueEntryId" = q.id
  WHERE (a.id IS NULL OR a."bookingPath" = 'SCHEDULE')
    AND COALESCE(q."calledAt", q."serviceStartedAt", q."completedAt") IS NOT NULL
), last_priority AS (
  SELECT DISTINCT ON (session_id) session_id, call_time, id
  FROM calls
  WHERE is_priority
  ORDER BY session_id, call_time DESC, id DESC
), rotation AS (
  SELECT c.session_id, LEAST(2, COUNT(*))::INTEGER AS regular_calls
  FROM calls c
  LEFT JOIN last_priority p ON p.session_id = c.session_id
  WHERE NOT c.is_priority
    AND (p.id IS NULL OR (c.call_time, c.id) > (p.call_time, p.id))
  GROUP BY c.session_id
)
UPDATE "QueueSession" s
SET "regularCallsSincePriority" = r.regular_calls
FROM rotation r
WHERE s.id = r.session_id;

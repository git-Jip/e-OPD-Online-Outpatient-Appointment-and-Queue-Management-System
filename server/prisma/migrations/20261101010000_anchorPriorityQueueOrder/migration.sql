BEGIN;

-- Save placements separately from permanent queue numbers. Readers do not
-- rebuild or reshuffle this list after a claim is approved.
ALTER TABLE "QueueSession"
ADD COLUMN "scheduleQueueOrder" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

-- Preserve the existing displayed waiting order at rollout, including priority
-- turns already advanced in this session. Called/serving patients remain pinned
-- by status; finished records, appointment lanes and queue numbers stay intact.
WITH waiting AS (
  SELECT q.id, q."queueSessionId", q."queueNumber", COALESCE(a."startTime", '') AS start_time,
    COALESCE(p.status = 'APPROVED', false) AS priority,
    s."regularCallsSincePriority" AS regular_calls
  FROM "QueueEntry" q
  JOIN "QueueSession" s ON s.id = q."queueSessionId"
  LEFT JOIN "Appointment" a ON a.id = q."appointmentId"
  LEFT JOIN "PriorityRequest" p ON p."queueEntryId" = q.id
  WHERE q.status = 'WAITING' AND (a.id IS NULL OR a."bookingPath" = 'SCHEDULE')
), ranked AS (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY "queueSessionId", priority ORDER BY start_time, "queueNumber"
  ) AS lane_rank
  FROM waiting
), orders AS (
  SELECT "queueSessionId", ARRAY_AGG(id ORDER BY
    CASE WHEN priority THEN GREATEST(0, 2 - regular_calls) + (lane_rank - 1) * 2 + 0.5
      ELSE lane_rank END, "queueNumber") AS queue_ids
  FROM ranked GROUP BY "queueSessionId"
)
UPDATE "QueueSession" s SET "scheduleQueueOrder" = o.queue_ids
FROM orders o WHERE s.id = o."queueSessionId";

COMMIT;

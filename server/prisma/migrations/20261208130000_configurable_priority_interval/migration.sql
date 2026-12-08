BEGIN;
ALTER TABLE "DoctorProfile" ADD COLUMN "priorityInterval" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "QueueSession" ADD COLUMN "priorityInterval" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_priorityInterval_check"
  CHECK ("priorityInterval" BETWEEN 2 AND 100);
ALTER TABLE "QueueSession" ADD CONSTRAINT "QueueSession_priorityInterval_check"
  CHECK ("priorityInterval" BETWEEN 2 AND 100);
-- Existing queues retain their exact saved order and every-third policy.
-- Future sessions inherit the doctor's setting in assignQueueEntry.
COMMIT;

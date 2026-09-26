ALTER TYPE "NotificationStatus" ADD VALUE 'PROCESSING';

ALTER TABLE "Notification"
ADD COLUMN "deduplicationKey" VARCHAR(255),
ADD COLUMN "providerMessageId" VARCHAR(255),
ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastAttemptAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Notification_deduplicationKey_key"
ON "Notification"("deduplicationKey");

CREATE TABLE "UserMfaAttempt" (
  "userId" UUID NOT NULL,
  "windowStartedAt" TIMESTAMP(3) NOT NULL,
  "attemptCount" INTEGER NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "UserMfaAttempt_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "UserMfaAttempt_count_positive_check" CHECK ("attemptCount" > 0)
);

ALTER TABLE "UserMfaAttempt"
  ADD CONSTRAINT "UserMfaAttempt_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

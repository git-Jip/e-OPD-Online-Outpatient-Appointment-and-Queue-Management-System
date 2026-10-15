CREATE TABLE "UserMfaFactor" (
    "userId" UUID NOT NULL,
    "secretEnvelope" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "lastAcceptedStep" BIGINT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserMfaFactor_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "UserMfaFactor_version_positive_check" CHECK ("version" > 0),
    CONSTRAINT "UserMfaFactor_step_nonnegative_check"
      CHECK ("lastAcceptedStep" IS NULL OR "lastAcceptedStep" >= 0)
);

CREATE TABLE "UserMfaRecoveryCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMfaRecoveryCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserMfaSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "clerkSessionId" VARCHAR(128) NOT NULL,
    "factorVersion" INTEGER NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "stepUpAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMfaSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UserMfaSession_factor_version_positive_check" CHECK ("factorVersion" > 0),
    CONSTRAINT "UserMfaSession_expiry_check" CHECK ("expiresAt" > "verifiedAt"),
    CONSTRAINT "UserMfaSession_step_up_check"
      CHECK ("stepUpAt" IS NULL OR "stepUpAt" >= "verifiedAt")
);

CREATE UNIQUE INDEX "UserMfaRecoveryCode_userId_codeHash_key"
  ON "UserMfaRecoveryCode"("userId", "codeHash");
CREATE INDEX "UserMfaRecoveryCode_userId_usedAt_idx"
  ON "UserMfaRecoveryCode"("userId", "usedAt");
CREATE UNIQUE INDEX "UserMfaSession_userId_clerkSessionId_key"
  ON "UserMfaSession"("userId", "clerkSessionId");
CREATE INDEX "UserMfaSession_userId_expiresAt_idx"
  ON "UserMfaSession"("userId", "expiresAt");

ALTER TABLE "UserMfaFactor"
  ADD CONSTRAINT "UserMfaFactor_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserMfaRecoveryCode"
  ADD CONSTRAINT "UserMfaRecoveryCode_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserMfaSession"
  ADD CONSTRAINT "UserMfaSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

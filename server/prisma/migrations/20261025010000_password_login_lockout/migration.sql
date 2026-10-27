-- Add durable password-attempt protection without changing existing identities.
CREATE TABLE "PasswordLoginAttempt" (
    "emailHash" VARCHAR(64) NOT NULL,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL,
    "blockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasswordLoginAttempt_pkey" PRIMARY KEY ("emailHash")
);

CREATE TABLE "PasswordLoginGrant" (
    "sessionId" UUID NOT NULL,
    "authUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordLoginGrant_pkey" PRIMARY KEY ("sessionId")
);

-- Keep currently signed-in users working during rollout. New password sessions
-- must obtain a grant through the application sign-in endpoint.
INSERT INTO "PasswordLoginGrant" ("sessionId", "authUserId")
SELECT s."id", substring(u."firebaseUid" FROM 10)::uuid
FROM "UserAuthSession" s
JOIN "User" u ON u."id" = s."userId"
WHERE s."revokedAt" IS NULL
  AND s."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
  AND u."firebaseUid" ~* '^supabase:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
ON CONFLICT ("sessionId") DO NOTHING;

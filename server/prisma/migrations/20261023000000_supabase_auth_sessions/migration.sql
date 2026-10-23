CREATE TABLE "UserAuthSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserAuthSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UserAuthSession_userId_revokedAt_idx" ON "UserAuthSession"("userId", "revokedAt");
CREATE INDEX "UserAuthSession_expiresAt_idx" ON "UserAuthSession"("expiresAt");

ALTER TABLE "UserAuthSession" ADD CONSTRAINT "UserAuthSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

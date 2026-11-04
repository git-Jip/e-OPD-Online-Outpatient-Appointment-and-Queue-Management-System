CREATE TABLE "PwaOfflineDevice" (
  "id" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "actorUserId" UUID NOT NULL,
  "sessionId" VARCHAR(255) NOT NULL,
  "roleCode" VARCHAR(40) NOT NULL,
  "scopeHash" CHAR(64) NOT NULL,
  "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "revokedAt" TIMESTAMPTZ(3),
  CONSTRAINT "PwaOfflineDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PwaOfflineDevice_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PwaOfflineDevice_actorUserId_deviceId_expiresAt_idx" ON "PwaOfflineDevice"("actorUserId", "deviceId", "expiresAt");
CREATE TABLE "PwaOfflineAction" (
  "id" UUID NOT NULL,
  "deviceGrantId" UUID NOT NULL,
  "payloadHash" CHAR(64) NOT NULL,
  "state" VARCHAR(20) NOT NULL,
  "response" JSONB NOT NULL,
  "capturedAt" TIMESTAMPTZ(3) NOT NULL,
  "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PwaOfflineAction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PwaOfflineAction_deviceGrantId_fkey" FOREIGN KEY ("deviceGrantId") REFERENCES "PwaOfflineDevice"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "PwaOfflineAction_deviceGrantId_receivedAt_idx" ON "PwaOfflineAction"("deviceGrantId", "receivedAt");

-- Device grants and replay receipts are server-only, including when deployed
-- to a database that also exposes browser-facing roles through a data API.
ALTER TABLE "PwaOfflineDevice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PwaOfflineAction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PwaOfflineDevice", "PwaOfflineAction" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PwaOfflineDevice", "PwaOfflineAction" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PwaOfflineDevice", "PwaOfflineAction" FROM authenticated;
  END IF;
END $$;

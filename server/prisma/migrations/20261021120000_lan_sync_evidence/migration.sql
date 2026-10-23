BEGIN;
-- CreateEnum
CREATE TYPE "LanApplicationState" AS ENUM ('RECEIVED', 'WAITING', 'REVIEW', 'APPLIED', 'RESOLVED');

-- CreateTable
CREATE TABLE "LanOperationReceipt" (
    "id" UUID NOT NULL,
    "serverId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "operationId" UUID NOT NULL,
    "preparationId" UUID NOT NULL,
    "sequence" BIGINT NOT NULL,
    "protocolVersion" INTEGER NOT NULL DEFAULT 1,
    "payloadHash" CHAR(64) NOT NULL,
    "encryptedEnvelope" BYTEA NOT NULL,
    "keyId" VARCHAR(100) NOT NULL,
    "capturedAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanOperationReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LanApplicationWork" (
    "receiptId" UUID NOT NULL,
    "state" "LanApplicationState" NOT NULL DEFAULT 'RECEIVED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "lastErrorCode" VARCHAR(80),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanApplicationWork_pkey" PRIMARY KEY ("receiptId")
);

-- CreateTable
CREATE TABLE "LanReviewOutcome" (
    "id" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "actorUserId" UUID NOT NULL,
    "decisionCode" VARCHAR(80) NOT NULL,
    "evidenceHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LanReviewOutcome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LanApplicationMapping" (
    "receiptId" UUID NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "canonicalId" UUID NOT NULL,

    CONSTRAINT "LanApplicationMapping_pkey" PRIMARY KEY ("receiptId","entityType")
);

-- CreateIndex
CREATE UNIQUE INDEX "LanOperationReceipt_serverId_operationId_key" ON "LanOperationReceipt"("serverId", "operationId");

-- CreateIndex
CREATE UNIQUE INDEX "LanOperationReceipt_scopeId_epoch_sequence_key" ON "LanOperationReceipt"("scopeId", "epoch", "sequence");

-- CreateIndex
CREATE INDEX "LanApplicationWork_state_nextAttemptAt_idx" ON "LanApplicationWork"("state", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "LanReviewOutcome_receiptId_createdAt_idx" ON "LanReviewOutcome"("receiptId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "LanPreparation_id_scopeId_serverId_epoch_key" ON "LanPreparation"("id", "scopeId", "serverId", "epoch");

-- AddForeignKey
ALTER TABLE "LanOperationReceipt" ADD CONSTRAINT "LanOperationReceipt_preparationId_scopeId_serverId_epoch_fkey" FOREIGN KEY ("preparationId", "scopeId", "serverId", "epoch") REFERENCES "LanPreparation"("id", "scopeId", "serverId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanApplicationWork" ADD CONSTRAINT "LanApplicationWork_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "LanOperationReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanReviewOutcome" ADD CONSTRAINT "LanReviewOutcome_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "LanOperationReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LanApplicationMapping" ADD CONSTRAINT "LanApplicationMapping_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "LanOperationReceipt"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LanOperationReceipt" ADD CONSTRAINT "LanReceipt_limits" CHECK (
  epoch > 0 AND sequence > 0 AND "protocolVersion" = 1 AND "payloadHash" ~ '^[a-f0-9]{64}$'
  AND octet_length("encryptedEnvelope") BETWEEN 28 AND 1048576 AND length("keyId") > 0
  AND "receivedAt" >= "capturedAt");
ALTER TABLE "LanApplicationWork" ADD CONSTRAINT "LanWork_limits" CHECK (
  attempts BETWEEN 0 AND 20 AND ("lastErrorCode" IS NULL OR "lastErrorCode" ~ '^[A-Z0-9_]{1,80}$')
  AND ("nextAttemptAt" IS NULL OR state IN ('RECEIVED', 'WAITING')));
ALTER TABLE "LanReviewOutcome" ADD CONSTRAINT "LanReview_limits" CHECK (
  "evidenceHash" ~ '^[a-f0-9]{64}$' AND "decisionCode" ~ '^[A-Z0-9_]{1,80}$');
ALTER TABLE "LanReviewOutcome" ADD CONSTRAINT "LanReview_actor_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION "LanEvidence_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'LAN receipt/review/mapping evidence is immutable'; END $$;
CREATE TRIGGER "LanReceipt_immutable" BEFORE UPDATE OR DELETE ON "LanOperationReceipt"
  FOR EACH ROW EXECUTE FUNCTION "LanEvidence_immutable"();
CREATE TRIGGER "LanReview_immutable" BEFORE UPDATE OR DELETE ON "LanReviewOutcome"
  FOR EACH ROW EXECUTE FUNCTION "LanEvidence_immutable"();
CREATE TRIGGER "LanMapping_immutable" BEFORE UPDATE OR DELETE ON "LanApplicationMapping"
  FOR EACH ROW EXECUTE FUNCTION "LanEvidence_immutable"();

CREATE FUNCTION "LanReceipt_capture_bounds"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "LanPreparation" p WHERE p.id = NEW."preparationId"
    AND p."preparedAt" <= NEW."capturedAt" AND p."expiresAt" > NEW."capturedAt"
    AND (p."revokedAt" IS NULL OR NEW."capturedAt" < p."revokedAt")) THEN
    RAISE EXCEPTION 'LAN receipt capture is outside the preparation bounds';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanReceipt_capture_bounds" BEFORE INSERT ON "LanOperationReceipt"
  FOR EACH ROW EXECUTE FUNCTION "LanReceipt_capture_bounds"();

CREATE FUNCTION "LanWork_progress"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'LAN work evidence cannot be deleted'; END IF;
  IF NEW."receiptId" <> OLD."receiptId" OR NEW.attempts < OLD.attempts OR NEW."updatedAt" < OLD."updatedAt"
    OR (OLD.state IN ('APPLIED','RESOLVED') AND NEW IS DISTINCT FROM OLD)
    OR (OLD.state = 'REVIEW' AND NEW.state IN ('RECEIVED','WAITING'))
    OR (OLD.state = 'WAITING' AND NEW.state = 'RECEIVED') THEN
    RAISE EXCEPTION 'LAN application progress cannot regress';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanWork_progress" BEFORE UPDATE OR DELETE ON "LanApplicationWork"
  FOR EACH ROW EXECUTE FUNCTION "LanWork_progress"();
COMMIT;

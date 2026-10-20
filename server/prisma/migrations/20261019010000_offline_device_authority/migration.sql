BEGIN;

-- CreateEnum
CREATE TYPE "OfflineQueueClaimReleaseReason" AS ENUM ('EXPIRED', 'RETURNED_ONLINE');

-- CreateTable
CREATE TABLE "OfflineDevice" (
    "id" UUID NOT NULL,
    "installationId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "publicKeyId" VARCHAR(100) NOT NULL,
    "publicKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "publicKey" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    "revokedAt" TIMESTAMP(3),
    "revocationReason" VARCHAR(500),

    CONSTRAINT "OfflineDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineVaultRecoveryEnvelope" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "vaultId" UUID NOT NULL,
    "envelopeVersion" INTEGER NOT NULL DEFAULT 1,
    "recoveryKeyId" VARCHAR(100) NOT NULL,
    "encryptedKeyEnvelope" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),

    CONSTRAINT "OfflineVaultRecoveryEnvelope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineAccessGrant" (
    "id" UUID NOT NULL,
    "preparationId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "vaultId" UUID NOT NULL,
    "recoveryEnvelopeId" UUID NOT NULL,
    "roleCode" "RoleCode" NOT NULL,
    "doctorId" UUID,
    "queueSessionId" UUID,
    "clinicDate" DATE NOT NULL,
    "allowedActionKinds" TEXT[],
    "scope" JSONB NOT NULL,
    "manifestHash" CHAR(64) NOT NULL,
    "formatVersion" INTEGER NOT NULL DEFAULT 1,
    "signingKeyId" VARCHAR(100) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "activatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revocationReason" VARCHAR(500),

    CONSTRAINT "OfflineAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineQueueClaim" (
    "id" UUID NOT NULL,
    "grantId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "queueSessionId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "clinicDate" DATE NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reconciledAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "releaseReason" "OfflineQueueClaimReleaseReason",
    "supersedesClaimId" UUID,

    CONSTRAINT "OfflineQueueClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OfflineDevice_installationId_key" ON "OfflineDevice"("installationId");

-- CreateIndex
CREATE INDEX "OfflineDevice_ownerUserId_revokedAt_idx" ON "OfflineDevice"("ownerUserId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineDevice_id_ownerUserId_key" ON "OfflineDevice"("id", "ownerUserId");

-- CreateIndex
CREATE INDEX "OfflineVaultRecoveryEnvelope_ownerUserId_deviceId_idx" ON "OfflineVaultRecoveryEnvelope"("ownerUserId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineVaultRecoveryEnvelope_deviceId_vaultId_envelopeVersi_key" ON "OfflineVaultRecoveryEnvelope"("deviceId", "vaultId", "envelopeVersion");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineRecovery_identity_key" ON "OfflineVaultRecoveryEnvelope"("id", "deviceId", "ownerUserId", "vaultId");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineAccessGrant_preparationId_key" ON "OfflineAccessGrant"("preparationId");

-- CreateIndex
CREATE INDEX "OfflineAccessGrant_ownerUserId_expiresAt_idx" ON "OfflineAccessGrant"("ownerUserId", "expiresAt");

-- CreateIndex
CREATE INDEX "OfflineAccessGrant_deviceId_issuedAt_idx" ON "OfflineAccessGrant"("deviceId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineGrant_claim_identity_key" ON "OfflineAccessGrant"("id", "deviceId", "ownerUserId", "queueSessionId", "doctorId", "clinicDate");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineQueueClaim_supersedesClaimId_key" ON "OfflineQueueClaim"("supersedesClaimId");

-- A retried activation must never recreate authority after return-to-live.
CREATE UNIQUE INDEX "OfflineQueueClaim_grantId_key" ON "OfflineQueueClaim"("grantId");

-- CreateIndex
CREATE INDEX "OfflineQueueClaim_deviceId_acquiredAt_idx" ON "OfflineQueueClaim"("deviceId", "acquiredAt");

-- CreateIndex
CREATE INDEX "OfflineQueueClaim_ownerUserId_acquiredAt_idx" ON "OfflineQueueClaim"("ownerUserId", "acquiredAt");

-- CreateIndex
CREATE UNIQUE INDEX "OfflineQueueClaim_one_unreleased_key" ON "OfflineQueueClaim"("queueSessionId") WHERE ("releasedAt" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "QueueSession_offline_identity_key" ON "QueueSession"("id", "doctorId", "queueDate");

-- AddForeignKey
ALTER TABLE "OfflineDevice" ADD CONSTRAINT "OfflineDevice_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineVaultRecoveryEnvelope" ADD CONSTRAINT "OfflineVaultRecoveryEnvelope_deviceId_ownerUserId_fkey" FOREIGN KEY ("deviceId", "ownerUserId") REFERENCES "OfflineDevice"("id", "ownerUserId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineAccessGrant" ADD CONSTRAINT "OfflineAccessGrant_deviceId_ownerUserId_fkey" FOREIGN KEY ("deviceId", "ownerUserId") REFERENCES "OfflineDevice"("id", "ownerUserId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineAccessGrant" ADD CONSTRAINT "OfflineAccessGrant_recoveryEnvelopeId_deviceId_ownerUserId_fkey" FOREIGN KEY ("recoveryEnvelopeId", "deviceId", "ownerUserId", "vaultId") REFERENCES "OfflineVaultRecoveryEnvelope"("id", "deviceId", "ownerUserId", "vaultId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineAccessGrant" ADD CONSTRAINT "OfflineAccessGrant_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineAccessGrant" ADD CONSTRAINT "OfflineAccessGrant_queueSessionId_doctorId_clinicDate_fkey" FOREIGN KEY ("queueSessionId", "doctorId", "clinicDate") REFERENCES "QueueSession"("id", "doctorId", "queueDate") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineQueueClaim" ADD CONSTRAINT "OfflineQueueClaim_grantId_deviceId_ownerUserId_queueSessio_fkey" FOREIGN KEY ("grantId", "deviceId", "ownerUserId", "queueSessionId", "doctorId", "clinicDate") REFERENCES "OfflineAccessGrant"("id", "deviceId", "ownerUserId", "queueSessionId", "doctorId", "clinicDate") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineQueueClaim" ADD CONSTRAINT "OfflineQueueClaim_queueSessionId_doctorId_clinicDate_fkey" FOREIGN KEY ("queueSessionId", "doctorId", "clinicDate") REFERENCES "QueueSession"("id", "doctorId", "queueDate") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfflineQueueClaim" ADD CONSTRAINT "OfflineQueueClaim_supersedesClaimId_fkey" FOREIGN KEY ("supersedesClaimId") REFERENCES "OfflineQueueClaim"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Prisma cannot express these time, scope and immutable-provenance checks.
ALTER TABLE "OfflineDevice" ADD CONSTRAINT "OfflineDevice_valid_key_lifecycle" CHECK (
    "publicKeyVersion" > 0 AND length(trim("publicKeyId")) > 0
    AND jsonb_typeof("publicKey") = 'object' AND NOT ("publicKey" ? 'd')
    AND (("revokedAt" IS NULL) = ("revocationReason" IS NULL))
    AND ("revokedAt" IS NULL OR ("revokedAt" >= "createdAt" AND length(trim("revocationReason")) > 0))
);
ALTER TABLE "OfflineVaultRecoveryEnvelope" ADD CONSTRAINT "OfflineRecovery_valid_envelope" CHECK (
    "envelopeVersion" > 0 AND length(trim("recoveryKeyId")) > 0
    AND length("encryptedKeyEnvelope") BETWEEN 80 AND 16384
);
ALTER TABLE "OfflineAccessGrant" ALTER COLUMN "allowedActionKinds" SET NOT NULL;
ALTER TABLE "OfflineAccessGrant" ADD CONSTRAINT "OfflineGrant_valid_window_scope" CHECK (
    "formatVersion" > 0 AND length(trim("signingKeyId")) > 0
    AND "manifestHash" ~ '^[0-9a-f]{64}$' AND jsonb_typeof("scope") = 'object'
    AND cardinality("allowedActionKinds") > 0 AND array_position("allowedActionKinds", NULL) IS NULL
    AND "expiresAt" > "issuedAt" AND "expiresAt" <= "issuedAt" + interval '12 hours'
    AND "clinicDate" = (("issuedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila')::date
    AND "expiresAt" <= ((("clinicDate" + 1)::timestamp AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'UTC')
    AND ("activatedAt" IS NULL OR ("activatedAt" >= "issuedAt" AND "activatedAt" < "expiresAt"))
    AND (("revokedAt" IS NULL) = ("revocationReason" IS NULL))
    AND ("revokedAt" IS NULL OR ("revokedAt" >= "issuedAt" AND length(trim("revocationReason")) > 0))
    AND CASE "roleCode"
      WHEN 'OPD_STAFF' THEN "doctorId" IS NULL AND "queueSessionId" IS NULL
        AND "allowedActionKinds" <@ ARRAY['patient.registration']
      WHEN 'DOCTOR' THEN "doctorId" IS NOT NULL
        AND "allowedActionKinds" <@ ARRAY['diagnosis.draft']
      WHEN 'DOCTOR_SECRETARY' THEN "doctorId" IS NOT NULL AND "queueSessionId" IS NOT NULL
        AND "allowedActionKinds" <@ ARRAY['queue.history', 'bill.draft', 'cash.capture']
      ELSE false END
);
ALTER TABLE "OfflineQueueClaim" ADD CONSTRAINT "OfflineClaim_valid_lifecycle" CHECK (
    "expiresAt" > "acquiredAt"
    AND (("releasedAt" IS NULL) = ("releaseReason" IS NULL))
    AND ("releasedAt" IS NULL OR "releasedAt" >= "acquiredAt")
    AND ("reconciledAt" IS NULL OR "reconciledAt" >= "acquiredAt")
    AND ("releaseReason" IS DISTINCT FROM 'EXPIRED' OR "releasedAt" >= "expiresAt")
    AND ("releaseReason" IS DISTINCT FROM 'RETURNED_ONLINE'
      OR ("reconciledAt" IS NOT NULL AND "releasedAt" >= "reconciledAt"))
    AND "supersedesClaimId" IS DISTINCT FROM "id"
);

CREATE FUNCTION "offline_authority_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mutable_fields text[];
  field_name text;
BEGIN
  mutable_fields := CASE TG_TABLE_NAME
    WHEN 'OfflineDevice' THEN ARRAY['revokedAt', 'revocationReason']
    WHEN 'OfflineAccessGrant' THEN ARRAY['activatedAt', 'revokedAt', 'revocationReason']
    WHEN 'OfflineQueueClaim' THEN ARRAY['reconciledAt', 'releasedAt', 'releaseReason']
    ELSE ARRAY[]::text[] END;
  IF (to_jsonb(NEW) - mutable_fields) IS DISTINCT FROM (to_jsonb(OLD) - mutable_fields) THEN
    RAISE EXCEPTION 'Offline authority provenance is immutable' USING ERRCODE = '23514';
  END IF;
  FOREACH field_name IN ARRAY mutable_fields LOOP
    IF (to_jsonb(OLD)->field_name) <> 'null'::jsonb
       AND (to_jsonb(NEW)->field_name) IS DISTINCT FROM (to_jsonb(OLD)->field_name) THEN
      RAISE EXCEPTION 'Offline lifecycle evidence cannot be replaced' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineDevice_immutable" BEFORE UPDATE ON "OfflineDevice"
  FOR EACH ROW EXECUTE FUNCTION "offline_authority_immutable"();
CREATE TRIGGER "OfflineRecovery_immutable" BEFORE UPDATE ON "OfflineVaultRecoveryEnvelope"
  FOR EACH ROW EXECUTE FUNCTION "offline_authority_immutable"();
CREATE TRIGGER "OfflineGrant_immutable" BEFORE UPDATE ON "OfflineAccessGrant"
  FOR EACH ROW EXECUTE FUNCTION "offline_authority_immutable"();
CREATE TRIGGER "OfflineClaim_immutable" BEFORE UPDATE ON "OfflineQueueClaim"
  FOR EACH ROW EXECUTE FUNCTION "offline_authority_immutable"();

CREATE FUNCTION "offline_claim_validate_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source "OfflineAccessGrant";
  predecessor "OfflineQueueClaim";
BEGIN
  SELECT * INTO source FROM "OfflineAccessGrant" WHERE "id" = NEW."grantId" FOR SHARE;
  IF NOT FOUND OR source."roleCode" <> 'DOCTOR_SECRETARY'
      OR NOT ('queue.history' = ANY(source."allowedActionKinds"))
      OR source."revokedAt" IS NOT NULL OR source."activatedAt" IS NULL
      OR NEW."acquiredAt" < source."activatedAt" OR NEW."expiresAt" > source."expiresAt" THEN
    RAISE EXCEPTION 'Offline claim requires an activated, eligible grant' USING ERRCODE = '23514';
  END IF;
  IF NEW."supersedesClaimId" IS NOT NULL THEN
    SELECT * INTO predecessor FROM "OfflineQueueClaim" WHERE "id" = NEW."supersedesClaimId";
    IF NOT FOUND OR predecessor."queueSessionId" <> NEW."queueSessionId"
        OR predecessor."releasedAt" IS NULL OR predecessor."releasedAt" > NEW."acquiredAt" THEN
      RAISE EXCEPTION 'Offline claim predecessor must be released in the same queue' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineClaim_validate_insert" BEFORE INSERT ON "OfflineQueueClaim"
  FOR EACH ROW EXECUTE FUNCTION "offline_claim_validate_insert"();

COMMIT;

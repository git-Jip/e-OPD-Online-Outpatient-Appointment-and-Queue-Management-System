BEGIN;
-- CreateTable
CREATE TABLE "LocalPreparationChallenge" (
    "id" UUID NOT NULL,
    "challenge" JSONB NOT NULL,
    "devicePublicKey" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LocalPreparationChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalAccessSession" (
    "id" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "csrfHash" CHAR(64) NOT NULL,
    "grantId" UUID NOT NULL,
    "scopeId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "devicePublicKey" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LocalAccessSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocalRequestNonce" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "nonceHash" CHAR(64) NOT NULL,
    "method" VARCHAR(6) NOT NULL,
    "path" VARCHAR(200) NOT NULL,
    "bodyHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LocalRequestNonce_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalAccessSession_tokenHash_key" ON "LocalAccessSession"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "LocalRequestNonce_nonceHash_key" ON "LocalRequestNonce"("nonceHash");

-- AddForeignKey
ALTER TABLE "LocalAccessSession" ADD CONSTRAINT "LocalAccessSession_grantId_scopeId_epoch_fkey" FOREIGN KEY ("grantId", "scopeId", "epoch") REFERENCES "LocalGrant"("id", "scopeId", "epoch") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LocalRequestNonce" ADD CONSTRAINT "LocalRequestNonce_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LocalAccessSession"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LocalAccessSession" ADD CONSTRAINT "LocalSession_limits" CHECK (
  "tokenHash" ~ '^[a-f0-9]{64}$' AND "csrfHash" ~ '^[a-f0-9]{64}$' AND "expiresAt" > "createdAt"
  AND "expiresAt" <= "createdAt" + interval '12 hours' AND jsonb_typeof("devicePublicKey") = 'object');
ALTER TABLE "LocalRequestNonce" ADD CONSTRAINT "LocalNonce_limits" CHECK (
  "nonceHash" ~ '^[a-f0-9]{64}$' AND "bodyHash" ~ '^[a-f0-9]{64}$'
  AND method IN ('GET','POST','DELETE') AND path ~ '^/api/lan/v1/[a-zA-Z0-9/-]+$');
CREATE FUNCTION "LocalAccess_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE mutable text;
BEGIN
  mutable := CASE TG_TABLE_NAME WHEN 'LocalAccessSession' THEN 'revokedAt'
    WHEN 'LocalPreparationChallenge' THEN 'consumedAt' ELSE 'usedAt' END;
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
    OR (to_jsonb(OLD)->mutable <> 'null'::jsonb AND to_jsonb(NEW)->mutable IS DISTINCT FROM to_jsonb(OLD)->mutable) THEN
    RAISE EXCEPTION 'Local access provenance cannot be rewritten';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LocalSession_preserve" BEFORE UPDATE OR DELETE ON "LocalAccessSession" FOR EACH ROW EXECUTE FUNCTION "LocalAccess_preserve"();
CREATE TRIGGER "LocalChallenge_preserve" BEFORE UPDATE OR DELETE ON "LocalPreparationChallenge" FOR EACH ROW EXECUTE FUNCTION "LocalAccess_preserve"();
CREATE TRIGGER "LocalNonce_preserve" BEFORE UPDATE OR DELETE ON "LocalRequestNonce" FOR EACH ROW EXECUTE FUNCTION "LocalAccess_preserve"();
COMMIT;

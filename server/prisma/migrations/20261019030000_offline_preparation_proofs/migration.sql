BEGIN;

CREATE TABLE "OfflineAuthorityChallenge" (
  "id" UUID NOT NULL,
  "ownerUserId" UUID NOT NULL,
  "clerkSessionId" VARCHAR(128) NOT NULL,
  "purpose" VARCHAR(20) NOT NULL,
  "nonce" VARCHAR(43) NOT NULL,
  "binding" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  CONSTRAINT "OfflineAuthorityChallenge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OfflineAuthorityChallenge_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineChallenge_valid" CHECK (
    "purpose" IN ('ENROLL', 'RECOVER') AND length("clerkSessionId") BETWEEN 10 AND 128
    AND "nonce" ~ '^[A-Za-z0-9_-]{43}$' AND jsonb_typeof("binding") = 'object'
    AND length("binding"::text) <= 16384
    AND "expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '5 minutes'
    AND ("consumedAt" IS NULL OR ("consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt"))
  )
);
CREATE INDEX "OfflineAuthorityChallenge_ownerUserId_expiresAt_idx" ON "OfflineAuthorityChallenge"("ownerUserId", "expiresAt");

CREATE TABLE "OfflineGrantActivation" (
  "grantId" UUID NOT NULL,
  "claimId" UUID,
  "signedGrant" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),
  CONSTRAINT "OfflineGrantActivation_pkey" PRIMARY KEY ("grantId"),
  CONSTRAINT "OfflineGrantActivation_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OfflineAccessGrant"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineGrantActivation_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "OfflineQueueClaim"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "OfflineActivation_valid" CHECK (jsonb_typeof("signedGrant") = 'object'
    AND "signedGrant" ?& ARRAY['alg', 'kid', 'v', 'payload', 'signature']
    AND length("signedGrant"::text) <= 400000 AND "signedGrant"->>'alg' = 'ES256'
    AND "signedGrant"->>'v' = '1')
);
CREATE UNIQUE INDEX "OfflineGrantActivation_claimId_key" ON "OfflineGrantActivation"("claimId");

CREATE FUNCTION "offline_preparation_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Offline proof and activation evidence cannot be deleted' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'OfflineAuthorityChallenge' THEN
    IF (to_jsonb(NEW) - 'consumedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'consumedAt')
        OR (OLD."consumedAt" IS NOT NULL AND NEW."consumedAt" IS DISTINCT FROM OLD."consumedAt") THEN
      RAISE EXCEPTION 'Offline challenge evidence is immutable' USING ERRCODE = '23514';
    END IF;
  ELSIF to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'Offline activation evidence is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineChallenge_immutable" BEFORE UPDATE OR DELETE ON "OfflineAuthorityChallenge"
  FOR EACH ROW EXECUTE FUNCTION "offline_preparation_immutable"();
CREATE TRIGGER "OfflineActivation_immutable" BEFORE UPDATE OR DELETE ON "OfflineGrantActivation"
  FOR EACH ROW EXECUTE FUNCTION "offline_preparation_immutable"();

CREATE FUNCTION "offline_activation_validate"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source "OfflineAccessGrant"; claim "OfflineQueueClaim";
BEGIN
  SELECT * INTO source FROM "OfflineAccessGrant" WHERE "id" = NEW."grantId" FOR SHARE;
  IF NOT FOUND OR source."activatedAt" IS NULL OR NEW."createdAt" < source."activatedAt"
      OR NEW."createdAt" >= source."expiresAt" THEN
    RAISE EXCEPTION 'Activation requires an active grant' USING ERRCODE = '23514';
  END IF;
  IF source."roleCode" = 'DOCTOR_SECRETARY' THEN
    SELECT * INTO claim FROM "OfflineQueueClaim" WHERE "id" = NEW."claimId";
    IF NOT FOUND OR claim."grantId" <> source."id" OR claim."releasedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Activation requires the same grant queue claim' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW."claimId" IS NOT NULL THEN
    RAISE EXCEPTION 'Only secretary activation holds a queue claim' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OfflineActivation_validate" BEFORE INSERT ON "OfflineGrantActivation"
  FOR EACH ROW EXECUTE FUNCTION "offline_activation_validate"();
COMMIT;

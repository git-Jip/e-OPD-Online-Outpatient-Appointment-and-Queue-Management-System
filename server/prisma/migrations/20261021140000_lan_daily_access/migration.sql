BEGIN;
-- AlterTable
ALTER TABLE "LanServer" ADD COLUMN     "localOrigin" VARCHAR(255);

-- CreateTable
CREATE TABLE "LanPreparationAccess" (
    "preparationId" UUID NOT NULL,
    "handoffHash" CHAR(64) NOT NULL,
    "challengeHash" CHAR(64) NOT NULL,
    "capability" JSONB NOT NULL,
    "devicePublicKey" JSONB NOT NULL,
    "clerkSessionId" VARCHAR(255) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LanPreparationAccess_pkey" PRIMARY KEY ("preparationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "LanPreparationAccess_handoffHash_key" ON "LanPreparationAccess"("handoffHash");

-- CreateIndex
CREATE UNIQUE INDEX "LanPreparationAccess_challengeHash_key" ON "LanPreparationAccess"("challengeHash");

-- AddForeignKey
ALTER TABLE "LanPreparationAccess" ADD CONSTRAINT "LanPreparationAccess_preparationId_fkey" FOREIGN KEY ("preparationId") REFERENCES "LanPreparation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LanPreparationAccess" ADD CONSTRAINT "LanAccess_limits" CHECK (
  "handoffHash" ~ '^[a-f0-9]{64}$' AND "challengeHash" ~ '^[a-f0-9]{64}$'
  AND jsonb_typeof(capability) = 'object' AND octet_length(capability::text) <= 16384
  AND jsonb_typeof("devicePublicKey") = 'object');
CREATE FUNCTION "LanAccess_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (to_jsonb(NEW) - 'consumedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'consumedAt')
    OR (OLD."consumedAt" IS NOT NULL AND NEW."consumedAt" IS DISTINCT FROM OLD."consumedAt") THEN
    RAISE EXCEPTION 'LAN handoff provenance is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanAccess_preserve" BEFORE UPDATE OR DELETE ON "LanPreparationAccess" FOR EACH ROW EXECUTE FUNCTION "LanAccess_preserve"();
CREATE FUNCTION "LanServer_preserve"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['revokedAt','localOrigin']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['revokedAt','localOrigin'])
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt")
    OR (NEW."localOrigin" IS DISTINCT FROM OLD."localOrigin" AND (OLD."localOrigin" IS NOT NULL OR EXISTS
      (SELECT 1 FROM "LanPreparation" WHERE "serverId" = OLD.id))) THEN
    RAISE EXCEPTION 'Enrolled LAN identity cannot be replaced';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "LanServer_preserve" BEFORE UPDATE ON "LanServer" FOR EACH ROW EXECUTE FUNCTION "LanServer_preserve"();
COMMIT;

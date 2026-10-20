DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "OfflineQueueClaim" WHERE "releaseReason" = 'ABANDONED') THEN
    RAISE EXCEPTION 'Resolve ABANDONED queue claims before reverting this migration';
  END IF;
END $$;

ALTER TYPE "OfflineQueueClaimReleaseReason" RENAME TO "OfflineQueueClaimReleaseReason_old";
CREATE TYPE "OfflineQueueClaimReleaseReason" AS ENUM ('EXPIRED', 'RETURNED_ONLINE');
ALTER TABLE "OfflineQueueClaim"
  ALTER COLUMN "releaseReason" TYPE "OfflineQueueClaimReleaseReason"
  USING ("releaseReason"::text::"OfflineQueueClaimReleaseReason");
DROP TYPE "OfflineQueueClaimReleaseReason_old";

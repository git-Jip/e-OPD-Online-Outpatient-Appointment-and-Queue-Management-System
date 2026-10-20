-- Existing activations were only accepted after verified persistent storage.
ALTER TABLE "OfflineGrantActivation"
  ADD COLUMN "persistenceVerified" BOOLEAN NOT NULL DEFAULT TRUE;

-- Future activations must record the signed browser result explicitly.
ALTER TABLE "OfflineGrantActivation"
  ALTER COLUMN "persistenceVerified" DROP DEFAULT;

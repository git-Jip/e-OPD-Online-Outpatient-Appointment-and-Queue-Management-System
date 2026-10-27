-- Only newly invited personnel are required to create a password before access.
-- Existing linked accounts, including Google users, retain their current sign-in.
ALTER TABLE "User"
ADD COLUMN "personnelPasswordSetupRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "personnelPasswordSetupClaimedAt" TIMESTAMP(3);

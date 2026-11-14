-- Revert application code first. Export referenced R2 objects and picture
-- metadata before this explicitly destructive rollback. R2 objects are retained.
BEGIN;
LOCK TABLE "DoctorProfile", "DoctorPictureCleanup" IN ACCESS EXCLUSIVE MODE;
ALTER TABLE "DoctorProfile" DROP COLUMN "profilePicture", DROP COLUMN "profilePictureRevision";
DROP TABLE "DoctorPictureCleanup";
COMMIT;

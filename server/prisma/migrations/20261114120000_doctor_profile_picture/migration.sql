ALTER TABLE "DoctorProfile"
  ADD COLUMN "profilePicture" JSONB,
  ADD COLUMN "profilePictureRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DoctorPictureCleanup" (
  "id" UUID NOT NULL,
  "bucket" VARCHAR(63) NOT NULL,
  "objectKey" VARCHAR(255) NOT NULL,
  "notBefore" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DoctorPictureCleanup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DoctorPictureCleanup_bucket_objectKey_key" ON "DoctorPictureCleanup"("bucket", "objectKey");
CREATE INDEX "DoctorPictureCleanup_notBefore_idx" ON "DoctorPictureCleanup"("notBefore");
ALTER TABLE "DoctorPictureCleanup" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "DoctorPictureCleanup" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "DoctorPictureCleanup" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "DoctorPictureCleanup" FROM authenticated;
  END IF;
END $$;

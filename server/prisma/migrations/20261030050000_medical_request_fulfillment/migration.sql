-- Preserve existing request/certificate statuses and historical release information.
-- New deliveries record the user who sent the online copy or completed hospital handover.
ALTER TABLE "MedicalRequest"
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "completedById" UUID;

ALTER TABLE "MedicalRequest" ADD CONSTRAINT "MedicalRequest_completedById_fkey"
  FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "MedicalRequest_completedById_idx" ON "MedicalRequest"("completedById");

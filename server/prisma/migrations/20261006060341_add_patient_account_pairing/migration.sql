-- CreateTable
CREATE TABLE "PatientAccountPairing" (
    "id" UUID NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "targetPatientId" UUID NOT NULL,
    "initiatedByUserId" UUID NOT NULL,
    "claimantUserId" UUID,
    "clerkUserId" VARCHAR(128),
    "clerkSessionId" VARCHAR(128),
    "legacyClaimId" UUID,
    "legacyClaimUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "boundAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "PatientAccountPairing_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PatientAccountPairing_expiry_after_creation_check"
      CHECK ("expiresAt" > "createdAt"),
    CONSTRAINT "PatientAccountPairing_complete_binding_check"
      CHECK (("claimantUserId" IS NULL AND "clerkUserId" IS NULL AND "clerkSessionId" IS NULL AND "boundAt" IS NULL)
          OR ("claimantUserId" IS NOT NULL AND "clerkUserId" IS NOT NULL AND "clerkSessionId" IS NOT NULL AND "boundAt" IS NOT NULL)),
    CONSTRAINT "PatientAccountPairing_complete_legacy_claim_check"
      CHECK (("legacyClaimId" IS NULL AND "legacyClaimUpdatedAt" IS NULL)
          OR ("legacyClaimId" IS NOT NULL AND "legacyClaimUpdatedAt" IS NOT NULL)),
    CONSTRAINT "PatientAccountPairing_consumed_after_binding_check"
      CHECK ("consumedAt" IS NULL OR ("boundAt" IS NOT NULL AND "consumedAt" >= "boundAt")),
    CONSTRAINT "PatientAccountPairing_one_terminal_state_check"
      CHECK ("consumedAt" IS NULL OR "cancelledAt" IS NULL)
);

-- CreateIndex
CREATE UNIQUE INDEX "PatientAccountPairing_codeHash_key" ON "PatientAccountPairing"("codeHash");

-- CreateIndex
CREATE INDEX "PatientAccountPairing_initiatedByUserId_targetPatientId_cre_idx" ON "PatientAccountPairing"("initiatedByUserId", "targetPatientId", "createdAt");

-- CreateIndex
CREATE INDEX "PatientAccountPairing_targetPatientId_expiresAt_idx" ON "PatientAccountPairing"("targetPatientId", "expiresAt");

-- CreateIndex
CREATE INDEX "PatientAccountPairing_claimantUserId_boundAt_idx" ON "PatientAccountPairing"("claimantUserId", "boundAt");

-- CreateIndex
CREATE INDEX "PatientAccountPairing_expiresAt_idx" ON "PatientAccountPairing"("expiresAt");

-- AddForeignKey
ALTER TABLE "PatientAccountPairing" ADD CONSTRAINT "PatientAccountPairing_targetPatientId_fkey" FOREIGN KEY ("targetPatientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientAccountPairing" ADD CONSTRAINT "PatientAccountPairing_initiatedByUserId_fkey" FOREIGN KEY ("initiatedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientAccountPairing" ADD CONSTRAINT "PatientAccountPairing_claimantUserId_fkey" FOREIGN KEY ("claimantUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientAccountPairing" ADD CONSTRAINT "PatientAccountPairing_legacyClaimId_fkey" FOREIGN KEY ("legacyClaimId") REFERENCES "PatientRecordClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

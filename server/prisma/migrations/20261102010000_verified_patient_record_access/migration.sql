-- Expand-only: preserve each hospital record and all its existing relationships.
CREATE TABLE "PatientRecordAccess" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "patientId" UUID NOT NULL,
  "verifiedById" UUID NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PatientRecordAccess_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PatientRecordAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientRecordAccess_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "PatientProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PatientRecordAccess_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PatientRecordAccess_patientId_key" ON "PatientRecordAccess"("patientId");
CREATE INDEX "PatientRecordAccess_userId_idx" ON "PatientRecordAccess"("userId");

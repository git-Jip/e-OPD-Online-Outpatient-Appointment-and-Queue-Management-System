BEGIN;

CREATE TABLE "DoctorConcernOption" (
  "id" UUID NOT NULL,
  "doctorId" UUID NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" UUID NOT NULL,
  "updatedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DoctorConcernOption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DoctorConcernOption_doctorId_fkey" FOREIGN KEY ("doctorId")
    REFERENCES "DoctorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DoctorConcernOption_createdById_fkey" FOREIGN KEY ("createdById")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DoctorConcernOption_updatedById_fkey" FOREIGN KEY ("updatedById")
    REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DoctorConcernOption_doctorId_isActive_idx"
  ON "DoctorConcernOption"("doctorId", "isActive");
CREATE UNIQUE INDEX "DoctorConcernOption_doctorId_active_label_key"
  ON "DoctorConcernOption"("doctorId", lower("label"))
  WHERE "isActive";

COMMIT;

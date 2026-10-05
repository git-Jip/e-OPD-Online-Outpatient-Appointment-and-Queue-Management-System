CREATE TYPE "MedicalRequestType" AS ENUM (
    'MEDICAL_CERTIFICATE',
    'MEDICAL_ABSTRACT',
    'PRESCRIPTION_COPY',
    'LABORATORY_REQUEST',
    'OTHER'
);

CREATE TYPE "MedicalRequestStatus" AS ENUM (
    'PENDING',
    'IN_REVIEW',
    'READY_FOR_RELEASE',
    'RELEASED',
    'CANCELLED'
);

CREATE TABLE "MedicalRequest" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "appointmentId" UUID,
    "requestType" "MedicalRequestType" NOT NULL,
    "status" "MedicalRequestStatus" NOT NULL DEFAULT 'PENDING',
    "purpose" VARCHAR(500) NOT NULL,
    "details" VARCHAR(1000),
    "preferredDate" DATE,
    "cancellationReason" VARCHAR(500),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicalRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MedicalRequest_patientId_status_createdAt_idx" ON "MedicalRequest"("patientId", "status", "createdAt");
CREATE INDEX "MedicalRequest_appointmentId_idx" ON "MedicalRequest"("appointmentId");

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_patientId_fkey"
FOREIGN KEY ("patientId") REFERENCES "PatientProfile"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MedicalRequest"
ADD CONSTRAINT "MedicalRequest_appointmentId_fkey"
FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

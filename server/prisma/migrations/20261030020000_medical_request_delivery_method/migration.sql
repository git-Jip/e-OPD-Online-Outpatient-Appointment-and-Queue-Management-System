CREATE TYPE "MedicalRequestDeliveryMethod" AS ENUM ('ONLINE', 'HOSPITAL_PICKUP');

ALTER TABLE "MedicalRequest"
ADD COLUMN "deliveryMethod" "MedicalRequestDeliveryMethod" NOT NULL DEFAULT 'ONLINE';

ALTER TABLE "PriorityRequest"
ADD COLUMN "documentFileName" VARCHAR(255),
ADD COLUMN "documentMimeType" VARCHAR(100),
ADD COLUMN "documentFileSize" INTEGER,
ADD COLUMN "documentStoragePath" VARCHAR(500);

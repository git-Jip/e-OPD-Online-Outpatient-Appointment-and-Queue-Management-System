import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { AppError } from "../common/utils/AppError.js";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

export const medicalRequestDocumentDirectory = path.resolve(
  currentDirectory,
  "..",
  "..",
  "storage",
  "medical-requests",
);

const allowedMedicalDocumentTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

function safeExtension(file) {
  const extension = path.extname(file.originalname).toLowerCase();

  if (extension && [".pdf", ".jpg", ".jpeg", ".png"].includes(extension)) {
    return extension;
  }

  const extensionByType = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
  };

  return extensionByType[file.mimetype] ?? "";
}

const medicalRequestDocumentStorage = multer.diskStorage({
  destination(_req, _file, callback) {
    fs.mkdirSync(medicalRequestDocumentDirectory, { recursive: true });
    callback(null, medicalRequestDocumentDirectory);
  },
  filename(_req, file, callback) {
    callback(null, `${crypto.randomUUID()}${safeExtension(file)}`);
  },
});

export const uploadMedicalRequestDocument = multer({
  storage: medicalRequestDocumentStorage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    if (!allowedMedicalDocumentTypes.has(file.mimetype)) {
      callback(
        new AppError("Upload a PDF, JPG, or PNG medical document only.", 400),
      );
      return;
    }

    callback(null, true);
  },
});

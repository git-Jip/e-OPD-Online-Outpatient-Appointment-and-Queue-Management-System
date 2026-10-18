import multer from "multer";
import { AppError } from "../common/utils/AppError.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, parts: 10 },
  fileFilter(_req, file, callback) {
    callback(["application/pdf", "image/jpeg", "image/png"].includes(file.mimetype)
      ? null : new AppError("Upload a PDF, JPG, or PNG priority ID.", 400), true);
  },
}).single("priorityId");

export function uploadPriorityId(req, res, next) {
  upload(req, res, (error) => next(error instanceof multer.MulterError
    ? new AppError(error.code === "LIMIT_FILE_SIZE" ? "Priority IDs must be 5 MB or smaller." : "The priority ID could not be processed.", 400)
    : error));
}

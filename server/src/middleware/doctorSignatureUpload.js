import multer from "multer";
import { AppError } from "../common/utils/AppError.js";

const signatureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
  fileFilter(_req, file, callback) {
    if (!["image/png", "image/jpeg"].includes(file.mimetype)) {
      return callback(new AppError("Upload a PNG or JPG signature image only.", 400));
    }
    callback(null, true);
  },
}).single("signature");

export function uploadDoctorSignature(req, res, next) {
  signatureUpload(req, res, (error) => {
    if (error?.name === "MulterError") {
      return next(new AppError(error.code === "LIMIT_FILE_SIZE"
        ? "Signature images must be 2 MB or smaller."
        : "Upload one signature image in the signature field.", 400));
    }
    next(error);
  });
}

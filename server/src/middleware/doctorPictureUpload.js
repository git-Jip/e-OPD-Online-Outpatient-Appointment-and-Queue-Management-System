import multer from "multer";
import { AppError } from "../common/utils/AppError.js";
import { maximumPictureUploadBytes } from "../services/doctorPictureImage.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maximumPictureUploadBytes, files: 1, fields: 0, parts: 1 },
  fileFilter(_req, file, callback) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.mimetype)) {
      return callback(new AppError("Upload a JPG, PNG, or WebP picture.", 400));
    }
    callback(null, true);
  },
}).single("picture");

export function uploadDoctorPicture(req, res, next) {
  upload(req, res, error => {
    if (error?.name === "MulterError") {
      return next(new AppError(error.code === "LIMIT_FILE_SIZE"
        ? "Profile pictures must be 5 MB or smaller."
        : "Upload one image in the picture field.", 400));
    }
    next(error);
  });
}

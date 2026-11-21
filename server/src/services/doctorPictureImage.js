import sharp from "sharp";
import { AppError } from "../common/utils/AppError.js";
import { maximumPictureBytes } from "./doctorPictureStorage.js";

export const maximumPictureUploadBytes = 5 * 1024 * 1024;

export async function normalizeDoctorPicture(file) {
  const source = file?.buffer;
  if (!Buffer.isBuffer(source) || !source.length) throw new AppError("Select a JPG, PNG, or WebP picture.", 400);
  if (source.length > maximumPictureUploadBytes) throw new AppError("Profile pictures must be 5 MB or smaller.", 400);
  try {
    const image = sharp(source, { limitInputPixels: 16_777_216, failOn: "warning" });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) !== 1 ||
        metadata.width < 32 || metadata.height < 32) {
      throw new AppError("Upload a single JPG, PNG, or WebP image at least 32 × 32 pixels.", 400);
    }
    const dimension = Math.min(512, metadata.width, metadata.height);
    const pixels = image.rotate().resize(dimension, dimension, {
      fit: "cover", position: "centre", withoutEnlargement: true,
    });
    const bytes = await pixels.webp({ quality: 90 }).toBuffer();
    if (bytes.length > maximumPictureBytes) throw new AppError("This picture is too detailed. Choose a simpler image.", 400);
    return bytes;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("The picture is invalid or could not be decoded.", 400);
  }
}

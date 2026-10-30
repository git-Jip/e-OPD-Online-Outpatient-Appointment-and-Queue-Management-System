import sharp from "sharp";
import { AppError } from "../common/utils/AppError.js";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PIXELS = 4096 * 2048;

export async function normalizeDoctorSignatureImage(file) {
  const source = file?.buffer;
  if (!Buffer.isBuffer(source) || source.length === 0) {
    throw new AppError("Select a PNG or JPG signature image.", 400);
  }
  if (source.length > MAX_BYTES) throw new AppError("Signature images must be 2 MB or smaller.", 400);
  const isPng = source.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = source[0] === 255 && source[1] === 216 && source[2] === 255;
  if (!isPng && !isJpeg) throw new AppError("Upload an actual PNG or JPG signature image.", 400);
  try {
    const image = sharp(source, { limitInputPixels: MAX_PIXELS, failOn: "warning" });
    const metadata = await image.metadata();
    if (!["png", "jpeg"].includes(metadata.format) || (metadata.pages ?? 1) !== 1) {
      throw new AppError("Upload a single PNG or JPG signature image.", 400);
    }
    if (metadata.width < 20 || metadata.height < 10
      || metadata.width > 4096 || metadata.height > 2048) {
      throw new AppError("Signature images must be between 20 × 10 and 4096 × 2048 pixels.", 400);
    }
    // Re-encode decoded pixels to strip original file metadata and embedded data.
    // A reusable signature never needs more than this display resolution.
    const { data, info } = await image.rotate().resize({
      width: 1200, height: 400, fit: "inside", withoutEnlargement: true,
    }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    if (data.length > MAX_BYTES) throw new AppError("The decoded signature image is too large.", 400);
    return {
      dataUrl: `data:image/png;base64,${data.toString("base64")}`,
      mimeType: "image/png",
      width: info.width,
      height: info.height,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("The signature image is invalid or could not be decoded.", 400);
  }
}

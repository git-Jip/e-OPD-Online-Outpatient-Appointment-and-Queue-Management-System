import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";

export const maximumPictureBytes = 256 * 1024;
let client;

export function isDoctorPictureStorageConfigured() {
  return Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_PROFILE_PICTURE_BUCKET);
}

function storageClient() {
  if (!isDoctorPictureStorageConfigured()) {
    throw new AppError("Profile picture storage is not configured. Contact the hospital administrator.", 503);
  }
  client ??= new S3Client({
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    region: "auto",
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 2,
  });
  return client;
}

export function assertDoctorPictureReference(reference) {
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(reference?.bucket ?? "") ||
      !/^doctor-profile-pictures\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.webp$/.test(reference?.objectKey ?? "")) {
    throw new AppError("The profile picture reference is invalid.", 500);
  }
}

async function send(command) {
  try {
    return await storageClient().send(command, { abortSignal: AbortSignal.timeout(15000) });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("Profile picture storage is unavailable. Please try again.", 503);
  }
}

export async function putDoctorPicture(reference, bytes) {
  assertDoctorPictureReference(reference);
  if (!Buffer.isBuffer(bytes) || bytes.length > maximumPictureBytes) throw new AppError("The profile picture is too large.", 400);
  await send(new PutObjectCommand({
    Bucket: reference.bucket, Key: reference.objectKey, Body: bytes, ContentLength: bytes.length,
    ContentType: "image/webp", CacheControl: "private, no-store",
  }));
}

export async function readDoctorPicture(reference) {
  assertDoctorPictureReference(reference);
  const response = await send(new GetObjectCommand({ Bucket: reference.bucket, Key: reference.objectKey }));
  if (!response.Body || response.ContentLength > maximumPictureBytes) throw new AppError("The profile picture could not be loaded.", 503);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.Body) {
      size += chunk.length;
      if (size > maximumPictureBytes) throw new Error("Image size exceeded.");
      chunks.push(chunk);
    }
  } catch {
    response.Body.destroy?.();
    throw new AppError("The profile picture could not be loaded.", 503);
  }
  return Buffer.concat(chunks);
}

export async function deleteDoctorPicture(reference) {
  assertDoctorPictureReference(reference);
  await send(new DeleteObjectCommand({ Bucket: reference.bucket, Key: reference.objectKey }));
}

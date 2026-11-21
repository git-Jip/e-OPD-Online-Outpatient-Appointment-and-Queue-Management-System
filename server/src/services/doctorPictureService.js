import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { normalizeDoctorPicture } from "./doctorPictureImage.js";
import { doctorPictureMetadata } from "./doctorPicturePresentation.js";
import { isDoctorPictureStorageConfigured, putDoctorPicture, readDoctorPicture } from "./doctorPictureStorage.js";

const pictureSelect = { id: true, profilePicture: true, profilePictureRevision: true };
const changedPicture = () => new AppError("Your profile picture changed in another session. Refresh and try again.", 409, { code: "DOCTOR_PICTURE_CHANGED" });
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function serializePicture(doctor) {
  return { picture: doctorPictureMetadata(doctor), revision: doctor.profilePictureRevision,
    storageConfigured: isDoctorPictureStorageConfigured() };
}

async function ownedDoctor(userId, database = prisma) {
  const doctor = await database.doctor.findUnique({ where: { userId }, select: pictureSelect });
  if (!doctor) throw new AppError("Doctor profile not found.", 404);
  return doctor;
}

export async function getOwnedDoctorPicture(userId) {
  return serializePicture(await ownedDoctor(userId));
}

export async function pictureContents(doctor) {
  if (!doctor.profilePicture) return { picture: null, revision: doctor.profilePictureRevision };
  const bytes = await readDoctorPicture(doctor.profilePicture);
  if (bytes.length !== doctor.profilePicture.size || digest(bytes) !== doctor.profilePicture.sha256) {
    throw new AppError("The profile picture could not be verified.", 503);
  }
  const { width, height } = doctorPictureMetadata(doctor);
  return { picture: { dataUrl: `data:image/webp;base64,${bytes.toString("base64")}`, mimeType: "image/webp",
    width, height }, revision: doctor.profilePictureRevision };
}

export async function getVisibleDoctorPicture(auth, doctorId, revision) {
  const doctor = await prisma.doctor.findFirst({
    where: { id: doctorId, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } } },
    select: { ...pictureSelect, userId: true, isAcceptingAppointments: true },
  });
  if (!doctor || (auth.role === "DOCTOR" && doctor.userId !== auth.userId) ||
      (auth.role === "PATIENT" && !doctor.isAcceptingAppointments)) {
    throw new AppError("Doctor picture not found.", 404);
  }
  if (revision !== undefined && revision !== doctor.profilePictureRevision) throw changedPicture();
  return pictureContents(doctor);
}

async function saveReference(context, revision, picture, candidateId) {
  return runSerializableTransaction(prisma, async transaction => {
    const before = await ownedDoctor(context.actorUserId, transaction);
    if (before.profilePictureRevision !== revision) throw changedPicture();
    if (!picture && !before.profilePicture) return serializePicture(before);
    const updated = await transaction.doctor.updateMany({
      where: { id: before.id, profilePictureRevision: revision },
      data: { profilePicture: picture ?? Prisma.DbNull, profilePictureRevision: { increment: 1 } },
    });
    if (updated.count !== 1) throw changedPicture();
    if (before.profilePicture) {
      // Keep the previous object through the maximum offsite snapshot window.
      await transaction.doctorPictureCleanup.create({ data: {
        bucket: before.profilePicture.bucket, objectKey: before.profilePicture.objectKey,
        notBefore: new Date(Date.now() + 24 * 60 * 60 * 1000),
      } });
    }
    if (candidateId) await transaction.doctorPictureCleanup.delete({ where: { id: candidateId } });
    await writeAuditTrail({
      ...context, database: transaction,
      action: picture ? "DOCTOR_PICTURE_SAVED" : "DOCTOR_PICTURE_REMOVED",
      entityType: "DOCTOR", entityId: before.id,
      oldValues: { picturePresent: Boolean(before.profilePicture), revision },
      newValues: { picturePresent: Boolean(picture), revision: revision + 1 },
    });
    return serializePicture({ ...before, profilePicture: picture, profilePictureRevision: revision + 1 });
  });
}

export async function saveDoctorPicture(context, file, revision) {
  const doctor = await ownedDoctor(context.actorUserId);
  if (doctor.profilePictureRevision !== revision) throw changedPicture();
  if (!isDoctorPictureStorageConfigured()) {
    throw new AppError("Profile picture storage is not configured. Contact the hospital administrator.", 503);
  }
  const bytes = await normalizeDoctorPicture(file);
  const { width, height } = await sharp(bytes).metadata();
  const reference = {
    bucket: env.R2_PROFILE_PICTURE_BUCKET,
    objectKey: `doctor-profile-pictures/${doctor.id}/${randomUUID()}.webp`,
    mimeType: "image/webp", width, height, size: bytes.length, sha256: digest(bytes),
  };
  // Record the candidate before upload so a crash cannot leave an untracked object.
  const candidate = await prisma.doctorPictureCleanup.create({ data: {
    bucket: reference.bucket, objectKey: reference.objectKey, notBefore: new Date(Date.now() + 60 * 60 * 1000),
  } });
  try {
    await putDoctorPicture(reference, bytes);
    return await saveReference(context, revision, reference, candidate.id);
  } catch (error) {
    // Cleanup checks the current reference too, including an ambiguous commit.
    await prisma.doctorPictureCleanup.updateMany({
      where: { id: candidate.id }, data: { notBefore: new Date() },
    }).catch(() => {});
    throw error;
  }
}

export async function removeDoctorPicture(context, revision) {
  return saveReference(context, revision, null);
}

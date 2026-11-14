import { createHash } from "node:crypto";
import { readDoctorPicture, assertDoctorPictureReference } from "./doctorPictureStorage.js";

export async function doctorPictureInventory(client) {
  const result = await client.query(
    'SELECT id AS "doctorId", "profilePicture" AS picture FROM public."DoctorProfile" WHERE "profilePicture" IS NOT NULL',
  );
  return result.rows.map(({ doctorId, picture }) => {
    assertDoctorPictureReference(picture);
    return { doctorId, ...picture, recorded_size: picture.size };
  });
}

export async function doctorPictureBackupBytes(reference) {
  const bytes = await readDoctorPicture(reference);
  const checksum = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== reference.size || checksum !== reference.sha256) {
    throw new Error("A profile picture changed or is missing during backup.");
  }
  return bytes;
}

export function validateRecoveredDoctorPictures(manifest, rows) {
  const files = manifest.doctorPictures ?? [];
  for (const { doctorId, picture } of rows) {
    assertDoctorPictureReference(picture);
    const file = files.find(item => item.doctorId === doctorId && item.bucket === picture.bucket &&
      item.objectKey === picture.objectKey && item.plaintextSha256 === picture.sha256 &&
      item.plaintextSize === picture.size);
    if (!file) throw new Error("A restored doctor picture is missing from the backup.");
  }
  return rows.length;
}

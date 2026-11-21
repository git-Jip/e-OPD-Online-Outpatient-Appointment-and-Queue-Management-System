export function doctorPictureMetadata(doctor) {
  return doctor?.profilePicture ? {
    doctorId: doctor.id,
    revision: doctor.profilePictureRevision,
    width: doctor.profilePicture.width ?? 256,
    height: doctor.profilePicture.height ?? 256,
    mimeType: "image/webp",
  } : null;
}

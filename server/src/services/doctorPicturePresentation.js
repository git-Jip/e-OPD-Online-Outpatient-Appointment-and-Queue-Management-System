export function doctorPictureMetadata(doctor) {
  return doctor?.profilePicture ? {
    doctorId: doctor.id,
    revision: doctor.profilePictureRevision,
    width: 256,
    height: 256,
    mimeType: "image/webp",
  } : null;
}

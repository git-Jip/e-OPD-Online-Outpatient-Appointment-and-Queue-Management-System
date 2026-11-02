import { prisma } from "../config/prisma.js";

// A pending/rejected/dismissed request never grants access. This table is only
// written by the ID-checked counter connection transaction.
export async function accessiblePatientIds(userId, database = prisma) {
  const [current, previous] = await Promise.all([
    database.patient.findUnique({ where: { userId }, select: { id: true } }),
    database.patientRecordAccess.findMany({ where: { userId }, select: { patientId: true } }),
  ]);
  return [...new Set([current?.id, ...previous.map((record) => record.patientId)].filter(Boolean))];
}

export async function patientAccountUserId(patient, database = prisma) {
  if (!patient?.id && !patient?.userId) return null;
  const access = await database.patientRecordAccess.findFirst({
    where: patient.id ? { patientId: patient.id } : { patient: { userId: patient.userId } },
    select: { userId: true },
  });
  return access?.userId ?? patient.userId;
}

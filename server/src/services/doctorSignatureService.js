import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { normalizeDoctorSignatureImage } from "./doctorSignatureImage.js";

const signatureSelect = { id: true, certificateSignature: true, certificateSignatureRevision: true };

function serializeSignature(doctor) {
  return {
    signature: doctor.certificateSignature
      ? { ...doctor.certificateSignature, revision: doctor.certificateSignatureRevision }
      : null,
    revision: doctor.certificateSignatureRevision,
  };
}

async function ownedDoctor(database, userId) {
  const doctor = await database.doctor.findUnique({ where: { userId }, select: signatureSelect });
  if (!doctor) throw new AppError("Doctor profile not found.", 404);
  return doctor;
}

export async function getDoctorSignature(userId) {
  return serializeSignature(await ownedDoctor(prisma, userId));
}

async function changeSignature(context, signature) {
  return runSerializableTransaction(prisma, async (transaction) => {
    const before = await ownedDoctor(transaction, context.actorUserId);
    const updated = await transaction.doctor.update({
      where: { id: before.id },
      data: {
        certificateSignature: signature ?? Prisma.DbNull,
        certificateSignatureRevision: { increment: 1 },
      },
      select: signatureSelect,
    });
    await writeAuditTrail({
      ...context, database: transaction,
      action: signature ? "DOCTOR_SIGNATURE_SAVED" : "DOCTOR_SIGNATURE_REMOVED",
      entityType: "Doctor", entityId: before.id,
      oldValues: { signaturePresent: Boolean(before.certificateSignature), revision: before.certificateSignatureRevision },
      newValues: { signaturePresent: Boolean(signature), revision: updated.certificateSignatureRevision },
    });
    return serializeSignature(updated);
  });
}

export async function saveDoctorSignature(context, file) {
  const signature = await normalizeDoctorSignatureImage(file);
  return changeSignature(context, { ...signature, updatedAt: new Date().toISOString() });
}

export async function removeDoctorSignature(context) {
  return changeSignature(context, null);
}

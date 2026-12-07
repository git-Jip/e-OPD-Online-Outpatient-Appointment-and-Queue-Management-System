import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { isVisitProof } from "../../../shared/medicalRequestCertificates.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { renderMedicalCertificatePdf } from "./medicalCertificatePdfService.js";
import { deleteMedicalRequestDocument, medicalRequestDocumentDirectory, storeMedicalRequestDocument } from "./documentStorageService.js";

export function visitProofSigningIssue(doctor) {
  const signature = doctor?.certificateSignature?.dataUrl;
  if (typeof signature !== "string" || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/u.test(signature) || signature.length > 3 * 1024 * 1024) {
    return "The doctor must save a signature before Proof of visit can be requested. Please contact the clinic.";
  }
  if (!doctor.licenseNumber?.trim()) return "The doctor must record a license number before Proof of visit can be requested. Please contact the clinic.";
  return "";
}

export async function renderVisitProofPdf(snapshot, certificateNumber, verificationUrl) {
  return renderMedicalCertificatePdf({ snapshot: { ...snapshot, template: "VISIT_PROOF_V1" }, certificateNumber, verificationUrl });
}

// Runs after payment commits, separately from settlement. Storage/PDF failures
// leave the paid request intact for the next mailbox refresh or recovery scan.
export async function preparePaidVisitProof(requestId) {
  let stored;
  let temporaryPath;
  try {
    return await prisma.$transaction(async db => {
      await db.$queryRaw`SELECT "id" FROM "MedicalRequest" WHERE "id" = ${requestId}::uuid FOR UPDATE`;
      const request = await db.medicalRequest.findUnique({ where: { id: requestId }, include: { paymentRecord: true, appointment: { include: { doctor: true } } } });
      if (!isVisitProof(request) || request.paymentRecord?.status !== "VERIFIED" ||
        !["PENDING", "IN_REVIEW"].includes(request.status) || request.documentStoragePath) return false;
      const savedSnapshot = request.certificateDraft?.visitProofSnapshot;
      if (!savedSnapshot || request.appointment?.status !== "COMPLETED" || request.appointment.patientId !== request.patientId ||
        savedSnapshot.appointmentId !== request.appointmentId || savedSnapshot.patientId !== request.patientId ||
        savedSnapshot.doctorId !== request.appointment.doctorId) return false;
      const issueDate = getBusinessDateText();
      await db.$queryRaw`SELECT "id" FROM "DoctorProfile" WHERE "id" = ${request.appointment.doctorId}::uuid FOR SHARE`;
      const doctor = await db.doctor.findUnique({ where: { id: request.appointment.doctorId } });
      if (visitProofSigningIssue(doctor)) return false;
      const snapshot = { ...savedSnapshot, issueDate, issuer: "Balayan Bayview Hospital and Medical Center", documentType: "Proof of visit",
        doctorName: formatDoctorName(doctor),
        licenseNumber: doctor.licenseNumber, signatureImage: { ...doctor.certificateSignature, revision: doctor.certificateSignatureRevision },
        signedAutomatically: true, template: "VISIT_PROOF_V1" };
      const certificateNumber = `PV-${issueDate.replaceAll("-", "")}-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
      const token = crypto.randomBytes(32).toString("base64url");
      const url = new URL(`/verify-certificate/${token}`, env.CLIENT_URL).toString();
      const buffer = await renderVisitProofPdf(snapshot, certificateNumber, url);
      await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
      temporaryPath = path.join(medicalRequestDocumentDirectory, `${crypto.randomUUID()}.pdf`);
      await fs.writeFile(temporaryPath, buffer, { flag: "wx" });
      stored = await storeMedicalRequestDocument(request.id, { path: temporaryPath, originalname: `${certificateNumber}.pdf`, mimetype: "application/pdf" });
      await db.medicalCertificateVersion.create({ data: { requestId, certificateNumber,
        verificationTokenHash: crypto.createHash("sha256").update(token).digest("hex"), snapshot,
        documentStoragePath: stored.storagePath, isSystemGenerated: true } });
      await db.medicalRequest.update({ where: { id: requestId }, data: {
        status: "READY_FOR_RELEASE", certificateRevision: { increment: 1 },
        documentFileName: `${certificateNumber}.pdf`, documentMimeType: "application/pdf", documentFileSize: BigInt(buffer.length),
        documentStoragePath: stored.storagePath, documentUploadedAt: new Date(), documentIssuedDate: new Date(`${issueDate}T00:00:00Z`),
      } });
      await db.auditTrail.create({ data: { action: "VISIT_PROOF_GENERATED", entityType: "MEDICAL_REQUEST", entityId: requestId,
        newValues: { certificateNumber, paymentId: request.paymentRecord.id, issuer: "HOSPITAL_SYSTEM", signingDoctorId: doctor.id, signatureRevision: doctor.certificateSignatureRevision } } });
      return true;
    }, { timeout: 30000 });
  } catch (error) {
    if (stored) await deleteMedicalRequestDocument(stored.storagePath).catch(() => {});
    throw error;
  } finally {
    if (temporaryPath && temporaryPath !== stored?.storagePath) await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

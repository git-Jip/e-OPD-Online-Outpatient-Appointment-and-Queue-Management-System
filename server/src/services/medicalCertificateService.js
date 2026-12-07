import { operationNow, afterOperationRollback } from "../config/operationContext.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { certificateAge, certificatePatientAddress } from "../../../shared/certificatePatient.js";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { assertMedicalRequestPreparation } from "./medicalRequestPolicy.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { buildPatientSearchWhere } from "../common/utils/patientSearch.js";
import { deleteMedicalRequestDocument, getMedicalRequestDocument, medicalRequestDocumentDirectory, storeMedicalRequestDocument } from "./documentStorageService.js";
import { renderMedicalCertificatePdf } from "./medicalCertificatePdfService.js";
import { hasMedicalRequestOnlineAccount, processMedicalRequestPayment, releaseDoctorMedicalRequest } from "./medicalRequestService.js";
import { certificateRestPeriodError } from "../../../shared/certificateRestPeriod.js";
import { CUSTOM_CERTIFICATE_TEMPLATE, MAX_CERTIFICATE_BODY_LENGTH, PREDEFINED_CERTIFICATE_TEMPLATE, certificateBodyError, certificateBodyText, createEmptyCertificateBody } from "../../../shared/certificateBody.js";

const point = z.tuple([z.number().finite().min(0).max(600), z.number().finite().min(0).max(160)]);
const templateSchema = z.enum([PREDEFINED_CERTIFICATE_TEMPLATE, CUSTOM_CERTIFICATE_TEMPLATE]);
const draftSchema = z.object({
  template: templateSchema.optional(),
  body: z.unknown().optional(),
  statement: z.string().trim().max(MAX_CERTIFICATE_BODY_LENGTH).default(""), recommendations: z.string().trim().max(1000).default(""),
  issueDate: z.string().date().optional().or(z.literal("")), validUntil: z.string().date().optional().or(z.literal("")),
  recipientDateOfBirth: z.string().date().optional().or(z.literal("")),
  recipientAddress: z.string().trim().max(500).optional(),
  restPeriod: z.unknown().optional(),
  signature: z.array(z.array(point).min(2).max(1000)).max(80).default([]),
}).refine(d => d.signature.reduce((n, s) => n + s.length, 0) <= 5000, { message: "Clear the signature and try again." });
const detailsSchema = z.object({
  patientId: z.string().uuid().optional(),
  appointmentId: z.string().uuid().nullable().optional(),
  purpose: z.string().trim().min(3).max(500), deliveryMethod: z.enum(["ONLINE", "HOSPITAL_PICKUP"]),
  // eslint-disable-next-line no-control-regex -- A manually entered name must fit on one line.
  recipientName: z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/u).optional(),
});
function checkRecipient(details) {
  if (Boolean(details.patientId) === Boolean(details.recipientName)) {
    throw new AppError("Select a registered patient or enter a recipient name.", 400);
  }
  if (details.recipientName && (details.appointmentId || details.deliveryMethod !== "HOSPITAL_PICKUP")) {
    throw new AppError("A recipient without a hospital record must collect the certificate at the hospital.", 400);
  }
}
const accountSelect = { accountOrigin: true, firebaseUid: true, passwordHash: true };
const patientInclude = { user: { select: accountSelect }, verifiedAccountAccess: { include: { user: { select: accountSelect } } } };
const include = { patient: { include: patientInclude }, doctor: true, appointment: true, request: { include: { paymentRecord: true, _count: { select: { certificateVersions: true } } } }, versions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } };
const nameOf = p => [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ");
const dateOf = d => d?.toISOString().slice(0, 10) ?? "";
const hash = t => crypto.createHash("sha256").update(t).digest("hex");
const activeAccount = { status: "ACTIVE", deletedAt: null, role: { code: "PATIENT", isActive: true } };
const activePatient = { OR: [{ user: activeAccount }, { verifiedAccountAccess: { user: activeAccount } }] };
const revisionOf = input => z.number().int().nonnegative().parse(input.revision);
function signatureOf(doctor) { return doctor.certificateSignature ? { ...doctor.certificateSignature, revision: doctor.certificateSignatureRevision } : null; }
async function doctorFor(userId, db = prisma) {
  const doctor = await db.doctor.findFirst({ where: { userId, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } } } });
  if (!doctor) throw new AppError("Doctor profile not found.", 404);
  return doctor;
}
async function patientFor(doctorId, input, db = prisma) {
  if (!input.patientId) return { patient: null, appointment: null };
  const patient = await db.patient.findFirst({ where: { id: input.patientId, ...activePatient }, include: patientInclude });
  if (!patient) throw new AppError("Select a registered patient.", 404);
  let appointment = null;
  if (input.appointmentId) {
    appointment = await db.appointment.findFirst({ where: { id: input.appointmentId, patientId: patient.id, doctorId } });
    if (!appointment) throw new AppError("The linked visit must belong to this patient and doctor.", 404);
  }
  if (!hasMedicalRequestOnlineAccount(patient) && input.deliveryMethod !== "HOSPITAL_PICKUP") throw new AppError("This patient has no online account. Choose hospital pickup.", 409);
  return { patient, appointment };
}
function contextOf(c) {
  return { patientId: c.patientId ?? null, appointmentId: c.appointmentId, patientName: c.patient ? nameOf(c.patient) : c.recipientName, dateOfBirth: c.patient ? dateOf(c.patient.dateOfBirth) : c.draft?.recipientDateOfBirth ?? "", patientAddress: c.patient ? certificatePatientAddress(c.patient) : c.draft?.recipientAddress ?? "",
    hasOnlineAccount: hasMedicalRequestOnlineAccount(c.patient), consultationDate: dateOf(c.appointment?.appointmentDate),
    doctorName: formatDoctorName(c.doctor), licenseNumber: c.doctor.licenseNumber,
    specialization: c.doctor.specialization, subSpecialization: c.doctor.subSpecialization,
    purpose: c.purpose, deliveryMethod: c.deliveryMethod,
    diagnosis: c.appointment?.diagnosis ?? "", canEdit: c.status !== "ISSUED" && !["REJECTED", "CANCELLED", "RELEASED"].includes(c.request?.status)
      && (!c.request?.requiresPaymentFirst || c.request.paymentRecord?.status === "VERIFIED") };
}
function snapshotOf(context, draft, signature) {
  const dateOfBirth = context.patientId ? context.dateOfBirth : draft.recipientDateOfBirth ?? context.dateOfBirth;
  const patientAddress = context.patientId ? context.patientAddress : draft.recipientAddress ?? context.patientAddress;
  return { patientName: context.patientName, dateOfBirth, patientAddress, consultationDate: context.consultationDate || null,
    doctorName: context.doctorName, licenseNumber: context.licenseNumber, purpose: context.purpose,
    ...draft,
    ...(draft.template ? { doctorSpecialization: context.specialization, doctorSubSpecialization: context.subSpecialization || null } : {}),
    ...(signature ? { signatureImage: signature } : {}) };
}
function applyCurrentRestStart(draft, today) {
  if (draft?.restPeriod?.type !== "DATE_RANGE") return draft;
  return { ...draft, restPeriod: { ...draft.restPeriod, from: today } };
}
function parseDraft(input, { action = "save", storedDraft } = {}) {
  let draft = draftSchema.parse(input);
  const today = getBusinessDateText();
  if (draft.template === undefined && storedDraft?.template === PREDEFINED_CERTIFICATE_TEMPLATE) {
    draft.template = PREDEFINED_CERTIFICATE_TEMPLATE;
  }
  const custom = draft.template === CUSTOM_CERTIFICATE_TEMPLATE;
  const storedCustom = storedDraft?.template === CUSTOM_CERTIFICATE_TEMPLATE;
  if (storedCustom && (!custom || draft.body === undefined)) {
    throw new AppError("Reopen this certificate in the updated editor to preserve its formatting.", 409);
  }
  if (custom && storedDraft && !storedCustom) {
    throw new AppError("Use the Certificate layout selector to switch an unprepared draft to Blank.", 409);
  }
  if (!Object.hasOwn(input, "restPeriod") && Object.hasOwn(storedDraft ?? {}, "restPeriod")) draft.restPeriod = storedDraft.restPeriod;
  if (!Object.hasOwn(input, "recipientDateOfBirth") && Object.hasOwn(storedDraft ?? {}, "recipientDateOfBirth")) {
    draft.recipientDateOfBirth = storedDraft.recipientDateOfBirth;
  }
  if (!Object.hasOwn(input, "recipientAddress") && Object.hasOwn(storedDraft ?? {}, "recipientAddress")) {
    draft.recipientAddress = storedDraft.recipientAddress;
  }
  if (custom) {
    const error = certificateBodyError(draft.body);
    if (error) throw new AppError(error, 400);
    if (draft.recommendations || draft.restPeriod != null) {
      throw new AppError("Write recommendations and rest instructions in the certificate body.", 400);
    }
    draft.statement = certificateBodyText(draft.body);
  } else {
    if (draft.body !== undefined) throw new AppError("This layout does not support a formatted certificate body.", 400);
    if (draft.statement.length > 2000) throw new AppError("Findings and diagnosis must be 2,000 characters or fewer.", 400);
    draft = applyCurrentRestStart(draft, today);
    const restError = certificateRestPeriodError(draft.restPeriod);
    if (restError) throw new AppError(restError, 400);
  }
  if (draft.template) draft.issueDate = today;
  draft.issueDate ||= today; draft.validUntil ||= "";
  if (draft.issueDate > today) throw new AppError("The issue date cannot be in the future.", 400);
  if (draft.recipientDateOfBirth && certificateAge(draft.recipientDateOfBirth, draft.issueDate) === null) {
    throw new AppError("Enter a valid birthdate on or before the issue date.", 400);
  }
  if (draft.validUntil && draft.validUntil < draft.issueDate) throw new AppError("The valid-until date cannot be before the issue date.", 400);
  if ((action === "finish" || (action === "preview" && !custom)) && draft.statement.trim().length < 10) {
    const field = custom ? "a certificate body" : draft.template === "PATIENT_SCOPE_V1" ? "findings and diagnosis" : "a certificate statement";
    throw new AppError(`Enter ${field} of at least 10 characters.`, 400);
  }
  return draft;
}

function emptyCertificateDraft(template = PREDEFINED_CERTIFICATE_TEMPLATE) {
  return parseDraft(template === CUSTOM_CERTIFICATE_TEMPLATE
    ? { template, body: createEmptyCertificateBody() }
    : { template });
}
function writable(c) {
  if (c.request) assertMedicalRequestPreparation(c.request);
  if (!contextOf(c).canEdit) throw new AppError("This certificate is read-only.", 409);
}
function isUnpreparedDraft(c) {
  return c.status === "DRAFT" && !c.issuedAt && !c.documentStoragePath && c.versions.length === 0 &&
    (!c.request || (["PENDING", "IN_REVIEW"].includes(c.request.status) && !c.request.documentStoragePath &&
      !c.request.documentUploadedAt && !c.request.releasedAt && c.request._count.certificateVersions === 0));
}
async function owned(userId, id, db = prisma) {
  const doctor = await doctorFor(userId, db);
  const c = await db.medicalCertificate.findFirst({ where: { id, doctorId: doctor.id }, include });
  if (!c) throw new AppError("Medical certificate not found.", 404);
  return c;
}
function row(c) {
  const version = c.versions.find(v => v.documentStoragePath === c.documentStoragePath);
  const p = c.request?.paymentRecord;
  return { id: c.id, status: c.status, revision: c.revision, canDeleteDraft: isUnpreparedDraft(c), purpose: c.purpose, deliveryMethod: c.deliveryMethod, requestId: c.requestId,
    patient: { id: c.patientId, name: c.patient ? nameOf(c.patient) : c.recipientName }, appointment: c.appointment ? { id: c.appointment.id, appointmentDate: dateOf(c.appointment.appointmentDate), startTime: c.appointment.startTime, bookingPath: c.appointment.bookingPath } : null,
    updatedAt: c.updatedAt.toISOString(), createdAt: c.createdAt.toISOString(), issuedAt: c.issuedAt?.toISOString() ?? null,
    archivedAt: c.archivedAt?.toISOString() ?? null,
    certificateNumber: version?.certificateNumber ?? null, documentAvailable: Boolean(c.documentStoragePath),
    payment: p ? { id: p.id, status: p.status, isPosted: p.isPosted, amountDue: Number(p.amountDue) } : null };
}
export async function listMedicalCertificatePatients(userId, query = {}) {
  const q = z.object({ search: z.string().trim().max(100).default(""), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) }).parse(query);
  const doctor = await doctorFor(userId);
  const where = { AND: [activePatient, buildPatientSearchWhere(q.search)] };
  const [patients, total] = await Promise.all([
    prisma.patient.findMany({ where, include: { ...patientInclude, appointments: { where: { doctorId: doctor.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.patient.count({ where }),
  ]);
  return { patients: patients.map(p => ({ id: p.id, name: nameOf(p), dateOfBirth: dateOf(p.dateOfBirth), patientAddress: certificatePatientAddress(p), hasOnlineAccount: hasMedicalRequestOnlineAccount(p), visits: p.appointments.map(a => ({ id: a.id, appointmentDate: dateOf(a.appointmentDate), startTime: a.startTime, bookingPath: a.bookingPath, source: a.source, status: a.status })) })),
    doctor: { name: formatDoctorName(doctor), licenseNumber: doctor.licenseNumber, specialization: doctor.specialization, subSpecialization: doctor.subSpecialization }, signature: signatureOf(doctor), pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.ceil(total / q.pageSize) } };
}
export async function listMedicalCertificates(userId, query = {}) {
  const q = z.object({
    status: z.enum(["DRAFT", "READY_FOR_RELEASE", "ISSUED", "ARCHIVED"]).optional(),
    search: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  }).parse(query);
  const doctor = await doctorFor(userId);
  const base = { doctorId: doctor.id, OR: [{ requestId: null }, { request: { status: { notIn: ["REJECTED", "CANCELLED"] } } }] };
  const active = { ...base, archivedAt: null };
  const archived = { ...base, archivedAt: { not: null }, status: "ISSUED" };
  const view = q.status === "ARCHIVED" ? archived : { ...active, status: q.status };
  const search = { contains: q.search, mode: "insensitive" };
  const where = q.search ? { ...view, AND: [{ OR: [
    { patient: buildPatientSearchWhere(q.search) },
    { recipientName: search },
    { purpose: search },
  ] }] } : view;

  return prisma.$transaction(async (db) => {
    const total = await db.medicalCertificate.count({ where });
    const totalPages = Math.ceil(total / q.pageSize);
    const page = Math.min(q.page, Math.max(1, totalPages));
    const certificates = await db.medicalCertificate.findMany({
      where,
      include,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * q.pageSize,
      take: q.pageSize,
    });
    const counts = { DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0, ARCHIVED: 0 };
    for (const group of await db.medicalCertificate.groupBy({ by: ["status"], where: active, _count: true })) {
      counts[group.status] = group._count;
    }
    counts.ARCHIVED = await db.medicalCertificate.count({ where: archived });
    return { certificates: certificates.map(row), counts, pagination: { page, pageSize: q.pageSize, total, totalPages } };
  }, { isolationLevel: "RepeatableRead" });
}
export async function startMedicalCertificate(userId, rawInput, metadata = {}) {
  const input = detailsSchema.extend({ idempotencyKey: z.string().uuid(), template: templateSchema.optional() }).parse(rawInput);
  checkRecipient(input);
  const fingerprint = hash(JSON.stringify(input));
  return runSerializableTransaction(prisma, async db => {
    await lockUserForUpdate(db, userId); const doctor = await doctorFor(userId, db);
    await patientFor(doctor.id, input, db);
    const previous = await db.auditTrail.findFirst({ where: { actorUserId: userId, action: "MEDICAL_CERTIFICATE_DRAFT_CREATED", newValues: { path: ["idempotencyKey"], equals: input.idempotencyKey } } });
    if (previous) {
      if (previous.newValues.inputHash !== fingerprint) throw new AppError("This creation key was already used for different certificate details.", 409);
      const c = await db.medicalCertificate.findFirst({ where: { id: previous.entityId, doctorId: doctor.id } });
      if (!c) throw new AppError("The original draft is unavailable.", 409);
      return { certificateId: c.id, reused: true, deliveryMethod: c.deliveryMethod };
    }
    const c = await db.medicalCertificate.create({ data: { doctorId: doctor.id, patientId: input.patientId ?? null, recipientName: input.recipientName, appointmentId: input.appointmentId ?? null, purpose: input.purpose, deliveryMethod: input.deliveryMethod,
      draft: emptyCertificateDraft(input.template) } });
    await db.auditTrail.create({ data: { actorUserId: userId, action: "MEDICAL_CERTIFICATE_DRAFT_CREATED", entityType: "MEDICAL_CERTIFICATE", entityId: c.id, newValues: { idempotencyKey: input.idempotencyKey, inputHash: fingerprint }, ipAddress: metadata.ipAddress ?? null, userAgent: metadata.userAgent?.slice(0, 500) ?? null } });
    return { certificateId: c.id, reused: false, deliveryMethod: c.deliveryMethod };
  });
}
export async function createMedicalCertificateFromRequest(userId, requestId, requestedTemplate) {
  const template = templateSchema.optional().parse(requestedTemplate);
  return runSerializableTransaction(prisma, async db => {
    await lockUserForUpdate(db, userId); const doctor = await doctorFor(userId, db);
    const request = await db.medicalRequest.findFirst({ where: { id: requestId, requestType: "MEDICAL_CERTIFICATE", OR: [{ doctorId: doctor.id }, { doctorId: null, appointment: { doctorId: doctor.id } }] }, include: { paymentRecord: true } });
    if (!request) throw new AppError("Medical request not found.", 404);
    assertMedicalRequestPreparation(request);
    let c = await db.medicalCertificate.findUnique({ where: { requestId } });
    if (!c) c = await db.medicalCertificate.create({ data: { doctorId: doctor.id, patientId: request.patientId, recipientName: request.recipientName, appointmentId: request.appointmentId, requestId, purpose: request.purpose, deliveryMethod: request.deliveryMethod,
      status: request.status === "RELEASED" ? "ISSUED" : request.status === "READY_FOR_RELEASE" ? "READY_FOR_RELEASE" : "DRAFT", draft: request.certificateDraft ?? (!request.documentStoragePath && !["RELEASED", "READY_FOR_RELEASE"].includes(request.status) ? emptyCertificateDraft(template) : undefined), revision: request.certificateRevision, documentStoragePath: request.documentStoragePath, issuedAt: request.releasedAt } });
    await db.medicalCertificateVersion.updateMany({ where: { requestId, certificateId: null }, data: { certificateId: c.id } });
    return { certificateId: c.id, reused: true, deliveryMethod: c.deliveryMethod };
  });
}
export async function getMedicalCertificateEditor(userId, id) {
  const c = await owned(userId, id); const current = c.versions.find(v => v.documentStoragePath === c.documentStoragePath);
  const context = { ...contextOf(c), canChangeLayout: isUnpreparedDraft(c) };
  const immutable = c.status === "ISSUED" && current;
  const draft = context.canEdit && c.status === "DRAFT" ? applyCurrentRestStart(c.draft, getBusinessDateText()) : c.draft;
  return { context: immutable ? { ...context, ...current.snapshot, patientAddress: current.snapshot.patientAddress ?? "", specialization: current.snapshot.doctorSpecialization ?? "", subSpecialization: current.snapshot.doctorSubSpecialization ?? null, diagnosis: "", canEdit: false } : context,
    draft: immutable ? current.snapshot : draft, signature: immutable ? current.snapshot.signatureImage ?? null : signatureOf(c.doctor),
    revision: c.revision, status: c.status, versions: c.versions.map(v => ({ id: v.id, certificateNumber: v.certificateNumber, createdAt: v.createdAt.toISOString() })) };
}
export async function saveMedicalCertificateDraft(userId, id, input) {
  const revision = revisionOf(input);
  await runSerializableTransaction(prisma, async db => {
    const c = await owned(userId, id, db); writable(c);
    const draft = parseDraft(input.draft, { storedDraft: c.draft });
    const saved = await db.medicalCertificate.updateMany({ where: { id, revision, status: c.status }, data: { draft, revision: { increment: 1 }, status: "DRAFT" } });
    if (saved.count !== 1) throw new AppError("This certificate changed. Reopen it to load the latest draft.", 409);
    if (c.requestId) await db.medicalRequest.update({ where: { id: c.requestId }, data: { certificateDraft: draft, certificateRevision: { increment: 1 }, status: "IN_REVIEW" } });
    await writeAuditTrail({ database: db, actorUserId: userId, action: "MEDICAL_CERTIFICATE_DRAFT_SAVED", entityType: "MEDICAL_CERTIFICATE", entityId: id,
      changedFields: ["draft", "revision"], oldValues: { revision }, newValues: { revision: revision + 1 } });
  });
  return getMedicalCertificateEditor(userId, id);
}
export async function changeMedicalCertificateLayout(userId, id, input, metadata = {}) {
  const template = templateSchema.parse(input.template);
  const revision = revisionOf(input);
  await runSerializableTransaction(prisma, async db => {
    const c = await owned(userId, id, db);
    if (!isUnpreparedDraft(c)) throw new AppError("Only an unprepared certificate draft can change layout.", 409);
    if (c.revision !== revision) throw new AppError("This certificate changed. Reopen it to load the latest draft.", 409);
    if (c.draft?.template === template) return;

    const draft = {
      ...emptyCertificateDraft(template),
      validUntil: c.draft?.validUntil ?? "",
      ...(Object.hasOwn(c.draft ?? {}, "recipientDateOfBirth") ? { recipientDateOfBirth: c.draft.recipientDateOfBirth } : {}),
      ...(Object.hasOwn(c.draft ?? {}, "recipientAddress") ? { recipientAddress: c.draft.recipientAddress } : {}),
      signature: c.draft?.signature ?? [],
    };
    if (draft.validUntil && draft.validUntil < draft.issueDate) {
      throw new AppError("The saved validity date has passed. Keep this draft's current layout or start a new certificate.", 409);
    }
    const saved = await db.medicalCertificate.updateMany({
      where: { id, revision, status: "DRAFT" },
      data: { draft, revision: { increment: 1 } },
    });
    if (saved.count !== 1) throw new AppError("This certificate changed. Reopen it to load the latest draft.", 409);
    if (c.request) {
      const linked = await db.medicalRequest.updateMany({
        where: { id: c.request.id, certificateRevision: c.request.certificateRevision, status: c.request.status },
        data: { certificateDraft: draft, certificateRevision: { increment: 1 } },
      });
      if (linked.count !== 1) throw new AppError("The patient's request changed. Reopen the draft before changing the layout.", 409);
    }
    await writeAuditTrail({
      database: db, actorUserId: userId, action: "MEDICAL_CERTIFICATE_LAYOUT_CHANGED", entityType: "MEDICAL_CERTIFICATE",
      entityId: id, changedFields: ["draft", "template", "revision"],
      oldValues: { template: c.draft?.template ?? null, revision }, newValues: { template, revision: revision + 1 },
      ipAddress: metadata.ipAddress, userAgent: metadata.userAgent?.slice(0, 500),
    });
  });
  return getMedicalCertificateEditor(userId, id);
}
export async function deleteMedicalCertificateDraft(userId, id, input, metadata = {}) {
  const revision = revisionOf(input);
  return runSerializableTransaction(prisma, async db => {
    await lockUserForUpdate(db, userId);
    const c = await owned(userId, id, db);
    if (!isUnpreparedDraft(c)) throw new AppError("Only an unfinished draft without a prepared certificate can be deleted.", 409);
    const removed = await db.medicalCertificate.deleteMany({ where: {
      id, doctorId: c.doctorId, revision, status: "DRAFT", issuedAt: null, documentStoragePath: null, versions: { none: {} },
    } });
    if (removed.count !== 1) throw new AppError("This draft changed. Reopen it before deleting.", 409);
    if (c.requestId) {
      const cleared = await db.medicalRequest.updateMany({ where: { id: c.requestId, certificateRevision: c.request.certificateRevision },
        data: { certificateDraft: Prisma.DbNull, certificateRevision: { increment: 1 } } });
      if (cleared.count !== 1) throw new AppError("The patient's request changed. Reopen the draft before deleting.", 409);
    }
    await db.auditTrail.create({ data: {
      actorUserId: userId, action: "MEDICAL_CERTIFICATE_DRAFT_DELETED", entityType: "MEDICAL_CERTIFICATE", entityId: id,
      oldValues: { revision, requestId: c.requestId }, ipAddress: metadata.ipAddress ?? null, userAgent: metadata.userAgent?.slice(0, 500) ?? null,
    } });
    return { certificateId: id, message: "Draft deleted." };
  });
}
export async function changeMedicalCertificateArchive(userId, id, archive, metadata = {}) {
  return runSerializableTransaction(prisma, async (db) => {
    const certificate = await owned(userId, id, db);
    if (certificate.status !== "ISSUED") throw new AppError("Only sent or completed certificates can be archived or restored.", 409);
    if (Boolean(certificate.archivedAt) === archive) return { certificate: row(certificate) };

    const updated = await db.medicalCertificate.update({
      where: { id }, data: { archivedAt: archive ? operationNow() : null }, include,
    });
    await db.auditTrail.create({ data: {
      actorUserId: userId, action: archive ? "MEDICAL_CERTIFICATE_ARCHIVED" : "MEDICAL_CERTIFICATE_RESTORED",
      entityType: "MEDICAL_CERTIFICATE", entityId: id,
      oldValues: { archivedAt: certificate.archivedAt?.toISOString() ?? null },
      newValues: { archivedAt: updated.archivedAt?.toISOString() ?? null },
      ipAddress: metadata.ipAddress ?? null, userAgent: metadata.userAgent?.slice(0, 500) ?? null,
    } });
    return { certificate: row(updated) };
  });
}
export async function previewUnsavedMedicalCertificate(userId, input) {
  const details = detailsSchema.parse(input);
  checkRecipient(details);
  const doctor = await doctorFor(userId);
  const { patient, appointment } = await patientFor(doctor.id, details);
  const context = contextOf({ ...details, patient, appointment, doctor, status: "DRAFT" });
  return renderMedicalCertificatePdf({ snapshot: snapshotOf(context, parseDraft(input.draft, { action: "preview" })), certificateNumber: "DRAFT", preview: true });
}
export async function previewMedicalCertificate(userId, id, input) {
  const c = await owned(userId, id);
  if (c.status === "ISSUED") return (await getMedicalCertificateDocument(userId, id)).body;
  writable(c);
  return renderMedicalCertificatePdf({ snapshot: snapshotOf(contextOf(c), parseDraft(input.draft, { action: "preview", storedDraft: c.draft })), certificateNumber: "DRAFT", preview: true });
}
export async function finishMedicalCertificate(userId, id, input) {
  if (input.confirmed !== true) throw new AppError("Confirm that you reviewed this certificate before signing.", 400);
  const revision = revisionOf(input); const c = await owned(userId, id); writable(c);
  const draft = parseDraft(input.draft, { action: "finish", storedDraft: c.draft });
  if (revision !== c.revision) throw new AppError("This certificate changed. Reopen it to load the latest draft.", 409);
  const signature = signatureOf(c.doctor);
  if (!signature) throw new AppError("Draw and save your signature before signing a certificate.", 409);
  if (!c.doctor.licenseNumber?.trim()) throw new AppError("Your license number must be recorded before signing a certificate.", 409);
  if (draft.template === "PATIENT_SCOPE_V1" && !c.doctor.specialization?.trim()) throw new AppError("Add your specialization to your doctor profile before signing a certificate.", 409);
  const snapshot = snapshotOf(contextOf(c), draft, signature);
  const certificateNumber = `MC-${draft.issueDate.replaceAll("-", "")}-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const token = crypto.randomBytes(32).toString("base64url");
  const verificationUrl = new URL(`/verify-certificate/${token}`, env.CLIENT_URL).toString();
  const buffer = await renderMedicalCertificatePdf({ snapshot, certificateNumber, verificationUrl });
  await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
  const filePath = path.join(medicalRequestDocumentDirectory, `${crypto.randomUUID()}.pdf`);
  await fs.writeFile(filePath, buffer, { flag: "wx" });
  let stored;
  let status = "READY_FOR_RELEASE";
  try {
    stored = await storeMedicalRequestDocument(c.requestId ?? c.id, { path: filePath, originalname: `${certificateNumber}.pdf`, mimetype: "application/pdf" });
    afterOperationRollback(() => deleteMedicalRequestDocument(stored.storagePath));
    const sentAutomatically = await runSerializableTransaction(prisma, async db => {
      const current = await owned(userId, id, db); writable(current);
      if (JSON.stringify(snapshotOf(contextOf(current), draft, signatureOf(current.doctor))) !== JSON.stringify(snapshot)) throw new AppError("The patient, doctor, or signature changed. Review the certificate again.", 409);
      let requestId = current.requestId;
      if (!requestId) requestId = (await db.medicalRequest.create({ data: { patientId: c.patientId, recipientName: c.recipientName, appointmentId: c.appointmentId, doctorId: c.doctorId, isDoctorCreated: true, requestType: "MEDICAL_CERTIFICATE", purpose: c.purpose, deliveryMethod: c.deliveryMethod, status: "IN_REVIEW" } })).id;
      const saved = await db.medicalCertificate.updateMany({ where: { id, revision, status: current.status, documentStoragePath: c.documentStoragePath }, data: { draft, revision: { increment: 1 }, requestId, status: "READY_FOR_RELEASE", documentStoragePath: stored.storagePath } });
      if (saved.count !== 1) throw new AppError("This certificate changed. Reopen it to load the latest version.", 409);
      await db.medicalRequest.update({ where: { id: requestId }, data: { doctorId: c.doctorId, certificateDraft: draft, certificateRevision: { increment: 1 }, status: "READY_FOR_RELEASE", documentFileName: `${certificateNumber}.pdf`, documentMimeType: "application/pdf", documentFileSize: BigInt(buffer.length), documentStoragePath: stored.storagePath, documentUploadedAt: operationNow(), documentUploadedByDoctorId: c.doctorId, documentIssuedDate: new Date(`${draft.issueDate}T00:00:00Z`), documentValidUntil: draft.validUntil ? new Date(`${draft.validUntil}T00:00:00Z`) : null } });
      if (!current.request?.paymentRecord) {
        const rate = await db.doctorServicePriceRule.findFirst({ where: { doctorId: c.doctorId, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST", isActive: true, removedAt: null } });
        if (!rate) throw new AppError("An active medical certificate price must be configured before preparation.", 409);
        await db.paymentRecord.create({ data: { medicalRequestId: requestId, doctorServicePriceRuleId: rate.id, subtotal: rate.amount, totalDiscount: 0, amountDue: rate.amount, amountPaid: 0, method: "CASH", status: "UNPAID", isPosted: false, lineItems: { create: { label: rate.name, amount: rate.amount, sortOrder: 0 } } } });
      }
      await db.medicalCertificateVersion.create({ data: { certificateId: id, requestId, certificateNumber, verificationTokenHash: hash(token), snapshot, documentStoragePath: stored.storagePath, generatedByDoctorId: c.doctorId } });
      const secretaries = await db.doctorSecretary.findMany({ where: { assignedDoctorId: c.doctorId, isActive: true, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } } }, select: { userId: true } });
      await db.notification.createMany({ data: secretaries.map(s => ({ userId: s.userId, medicalRequestId: requestId, appointmentId: c.appointmentId, type: "GENERAL", channel: "IN_APP", status: "SENT", title: "Medical certificate prepared", message: "A signed certificate is ready. Open Medical requests to handle payment and delivery.", sentAt: operationNow(), deduplicationKey: `certificate:prepared:${id}:${revision}:${s.userId}` })), skipDuplicates: true });
      await db.auditTrail.create({ data: { actorUserId: userId, action: "MEDICAL_CERTIFICATE_GENERATED", entityType: "MEDICAL_CERTIFICATE", entityId: id, newValues: { certificateNumber } } });
      return processMedicalRequestPayment(db, requestId);
    });
    if (sentAutomatically) status = "ISSUED";
  } catch (error) { await deleteMedicalRequestDocument(stored?.storagePath ?? filePath); throw error; }
  return { certificateId: id, status, certificate: { id, certificateNumber, verificationUrl } };
}
export async function releaseMedicalCertificate(userId, id) {
  const c = await owned(userId, id);
  if (!c.requestId) throw new AppError("Only a prepared certificate can be released.", 409);
  await releaseDoctorMedicalRequest(userId, c.requestId);
  return { certificate: row(await owned(userId, id)) };
}
export async function getMedicalCertificateDocument(userId, id) {
  const c = await owned(userId, id);
  if (!c.documentStoragePath || !["READY_FOR_RELEASE", "ISSUED"].includes(c.status)) throw new AppError("No finished PDF is available for this certificate.", 404);
  const version = c.versions.find(v => v.documentStoragePath === c.documentStoragePath);
  return { ...(await getMedicalRequestDocument(c.documentStoragePath)), mimeType: version ? "application/pdf" : c.request?.documentMimeType ?? "application/pdf",
    fileName: version ? `${version.certificateNumber}.pdf` : c.request?.documentFileName ?? "medical-certificate.pdf" };
}
export async function verifyMedicalCertificate(token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AppError("Certificate verification is unavailable.", 404);
  const version = await prisma.medicalCertificateVersion.findUnique({ where: { verificationTokenHash: hash(token) }, include: { certificate: true, request: true } });
  if (!version || version.request.status !== "RELEASED" || version.request.documentStoragePath !== version.documentStoragePath || (version.certificate && (version.certificate.status !== "ISSUED" || version.certificate.documentStoragePath !== version.documentStoragePath))) throw new AppError("Certificate verification is unavailable.", 404);
  const { doctorName, issueDate, validUntil } = version.snapshot;
  return { verified: true, certificateNumber: version.certificateNumber, doctorName,
    documentType: version.isSystemGenerated ? "Proof of visit" : "Doctor’s certificate",
    issuer: version.isSystemGenerated ? version.snapshot.issuer : null,
    signedAutomatically: version.snapshot.signedAutomatically === true,
    licenseNumber: version.snapshot.signedAutomatically ? version.snapshot.licenseNumber : null,
    issueDate, validUntil: validUntil || null, expired: Boolean(validUntil && validUntil < getBusinessDateText()) };
}
// Compatibility endpoint: old saved request links continue to open their certificate.
export async function certificateForLegacyRequest(userId, requestId) { return (await createMedicalCertificateFromRequest(userId, requestId)).certificateId; }
export const listMedicalCertificateVisits = listMedicalCertificatePatients;

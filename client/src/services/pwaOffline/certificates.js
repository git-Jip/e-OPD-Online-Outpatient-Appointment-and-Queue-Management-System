import { certificateDraftError, createCertificateDraft } from "../../components/medical/medicalCertificateUtils.js";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { certificatePatientAddress } from "../../../../shared/certificatePatient.js";
import { isVisitProof } from "../../../../shared/medicalRequestCertificates.js";
import { ensureEntities, hospitalClock } from "./projections.js";
import { offlineError, requestParams, requestPath, roleOf } from "./policy.js";

const clone = value => structuredClone(value);
const nameOf = value => value?.name ?? [value?.firstName, value?.middleName, value?.lastName, value?.suffix].filter(Boolean).join(" ");
const requireValue = (condition, message) => { if (!condition) throw offlineError(message); };
const readyStates = new Set(["DRAFT", "READY_FOR_RELEASE", "ISSUED"]);

function doctorDetails(account) {
  const doctor = account.certificatePatients?.doctor ?? (account.doctors ?? []).find(row => row.id === account.grant?.doctorId);
  requireValue(doctor && formatDoctorName(doctor), "Your doctor details are not saved on this device. Reconnect before preparing certificates.");
  return { name: formatDoctorName(doctor), licenseNumber: doctor.licenseNumber ?? "", specialization: doctor.specialization ?? "", subSpecialization: doctor.subSpecialization ?? null };
}

function patients(account) {
  const entities = ensureEntities(account);
  const result = new Map((account.certificatePatients?.patients ?? []).map(patient => [patient.id, clone(patient)]));
  for (const patient of Object.values(entities.patients)) {
    const saved = result.get(patient.id);
    if (!saved) result.set(patient.id, { id: patient.id, name: nameOf(patient), dateOfBirth: String(patient.dateOfBirth ?? "").slice(0, 10), patientAddress: certificatePatientAddress(patient), hasOnlineAccount: patient.hasOnlineAccount === true, visits: [] });
    else if (!saved.patientAddress) saved.patientAddress = certificatePatientAddress(patient);
  }
  for (const visit of Object.values(entities.appointments)) {
    const patient = result.get(visit.patient?.id);
    if (!patient || (visit.doctor?.id && visit.doctor.id !== account.grant?.doctorId)) continue;
    patient.visits ??= [];
    if (!patient.visits.some(row => row.id === visit.id)) patient.visits.push({ id: visit.id, appointmentDate: visit.appointmentDate, startTime: visit.startTime, bookingPath: visit.bookingPath, source: visit.source, status: visit.status });
  }
  return [...result.values()];
}

function rowContext(account, details) {
  const patient = patients(account).find(row => row.id === details.patientId);
  requireValue(patient, "Select a patient saved on this device.");
  const visit = patient.visits?.find(row => row.id === details.appointmentId);
  requireValue(!details.appointmentId || visit, "The linked visit must be saved for this patient and doctor.");
  requireValue(typeof details.purpose === "string" && details.purpose.trim().length >= 3 && details.purpose.trim().length <= 500, "Enter a purpose between 3 and 500 characters.");
  requireValue(["ONLINE", "HOSPITAL_PICKUP"].includes(details.deliveryMethod), "Choose how the patient will receive the certificate.");
  requireValue(patient.hasOnlineAccount || details.deliveryMethod === "HOSPITAL_PICKUP", "This patient has no saved online account. Choose hospital pickup.");
  const doctor = doctorDetails(account);
  return { patientId: patient.id, appointmentId: details.appointmentId || null, patientName: patient.name, dateOfBirth: patient.dateOfBirth ?? "", patientAddress: certificatePatientAddress(patient), hasOnlineAccount: patient.hasOnlineAccount === true,
    consultationDate: visit?.appointmentDate ?? "", doctorName: doctor.name, licenseNumber: doctor.licenseNumber, specialization: doctor.specialization, subSpecialization: doctor.subSpecialization,
    purpose: details.purpose.trim(), deliveryMethod: details.deliveryMethod, diagnosis: "", canEdit: true };
}

function validateDraft(input, createdAt, complete) {
  requireValue(input && typeof input.statement === "string" && typeof input.recommendations === "string", "Enter the certificate details.");
  const draft = clone(input);
  if (draft.template === "PATIENT_SCOPE_V1") draft.issueDate = hospitalClock(new Date(createdAt)).date;
  const error = certificateDraftError(draft, { requireStatement: complete });
  requireValue(!error, error);
  requireValue(/^\d{4}-\d{2}-\d{2}$/u.test(draft.issueDate) && new Date(`${draft.issueDate}T00:00:00Z`).toISOString().slice(0, 10) === draft.issueDate, "The certificate date is invalid.");
  if (draft.validUntil) requireValue(/^\d{4}-\d{2}-\d{2}$/u.test(draft.validUntil) && new Date(`${draft.validUntil}T00:00:00Z`).toISOString().slice(0, 10) === draft.validUntil, "The valid-until date is invalid.");
  requireValue(!draft.template || draft.template === "PATIENT_SCOPE_V1", "This certificate template is unavailable offline.");
  requireValue(Array.isArray(draft.signature ?? []) && (draft.signature ?? []).length <= 80 && (draft.signature ?? []).every(stroke => Array.isArray(stroke) && stroke.length >= 2 && stroke.length <= 1000 && stroke.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) && point[0] >= 0 && point[0] <= 600 && point[1] >= 0 && point[1] <= 160)) && (draft.signature ?? []).reduce((sum, stroke) => sum + stroke.length, 0) <= 5000, "Clear the signature drawing and try again.");
  return { ...draft, signature: draft.signature ?? [], validUntil: draft.validUntil ?? "" };
}

function editable(account, id, revision) {
  const entities = ensureEntities(account), editor = entities.editors[id], row = entities.certificates[id];
  requireValue(editor && row, "Open this certificate while connected before editing it offline.");
  const request = row.requestId ? entities.requests[row.requestId] : null;
  requireValue(!isVisitProof(request) && (!request?.requiresPaymentFirst || request.payment?.status === "VERIFIED"), "Reconnect and verify this request’s payment before preparing a certificate.");
  requireValue(editor.status === "DRAFT" && editor.context.canEdit !== false, "This certificate is read-only offline. Reconnect before changing a prepared or issued copy.");
  requireValue(Number.isInteger(revision) && revision === editor.revision, "This draft changed. Reopen it before saving.");
  return { entities, editor, row };
}

export function readCertificate(account, config) {
  const path = requestPath(config), params = requestParams(config), entities = ensureEntities(account);
  if (path === "/doctor/profile/signature") return { signature: account.signature ?? null, revision: account.signature?.revision ?? 0 };
  if (path === "/doctor/certificates/patients") {
    const search = (params.search ?? "").toLowerCase();
    const rows = patients(account).filter(row => (!params.patientId || row.id === params.patientId) && (!search || row.name.toLowerCase().includes(search)));
    const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 20)), page = Math.max(1, Number(params.page) || 1);
    return { patients: rows.slice((page - 1) * pageSize, page * pageSize), doctor: doctorDetails(account), signature: account.signature ?? null, pagination: { page, pageSize, total: rows.length, totalPages: Math.ceil(rows.length / pageSize) }, offlineSnapshot: true };
  }
  if (path === "/doctor/certificates") {
    const search = (params.search ?? "").toLowerCase(), rows = Object.values(entities.certificates).filter(row => !row.archivedAt);
    return { certificates: rows.filter(row => (!params.status || row.status === params.status) && (!search || row.patient.name.toLowerCase().includes(search))).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
      counts: Object.fromEntries([...readyStates].map(status => [status, rows.filter(row => row.status === status).length])), offlineSnapshot: true };
  }
  const id = path.match(/^\/doctor\/certificates\/([^/]+)$/u)?.[1];
  if (id && entities.editors[id]) return clone(entities.editors[id]);
  return null;
}

export function projectCertificate(account, config, kind, action) {
  if (!["signature", "certificateCreate", "certificateFromRequest", "certificateSave", "certificateDelete", "certificateFinish"].includes(kind)) return null;
  requireValue(roleOf(account.user) === "DOCTOR", "Only the doctor can prepare a certificate.");
  const entities = ensureEntities(account), body = config.data ?? {}, path = requestPath(config), now = action.createdAt;
  action.localIds ??= {};
  if (kind === "signature") {
    requireValue(typeof body.dataUrl === "string" && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/u.test(body.dataUrl) && body.dataUrl.length <= 2_800_000, "Draw and save a PNG signature of 2 MB or smaller.");
    const bytes = Uint8Array.from(atob(body.dataUrl.split(",")[1]), character => character.charCodeAt(0));
    requireValue(bytes.length > 24 && bytes.length <= 2 * 1024 * 1024 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte), "The signature image is invalid.");
    const dimensions = new DataView(bytes.buffer);
    const width = dimensions.getUint32(16), height = dimensions.getUint32(20);
    requireValue(width >= 20 && height >= 10 && width <= 4096 && height <= 2048, "Draw and save your signature again.");
    account.signature = { dataUrl: body.dataUrl, mimeType: "image/png", width, height, updatedAt: now, revision: (account.signature?.revision ?? 0) + 1 };
    for (const editor of Object.values(entities.editors)) if (editor.status === "DRAFT") editor.signature = clone(account.signature);
    return { data: { signature: clone(account.signature), revision: account.signature.revision }, changed: [`signature:${account.grant.doctorId}`] };
  }
  if (kind === "certificateCreate" || kind === "certificateFromRequest") {
    let details = body, requestId = null;
    if (kind === "certificateFromRequest") {
      requestId = path.split("/")[4];
      const existing = Object.values(entities.certificates).find(row => row.requestId === requestId);
      if (existing) return { data: { certificateId: existing.id, reused: true, deliveryMethod: existing.deliveryMethod }, changed: [] };
      const request = entities.requests[requestId];
      requireValue(!isVisitProof(request) && (!request?.requiresPaymentFirst || request.payment?.status === "VERIFIED"), "Reconnect and verify this request’s payment before preparing a certificate.");
      requireValue(request?.requestType === "MEDICAL_CERTIFICATE" && ["PENDING", "IN_REVIEW"].includes(request.status) && !request.document?.available, "This request is unavailable for offline certificate preparation.");
      details = { patientId: request.patient?.id, appointmentId: request.appointment?.id ?? null, purpose: request.purpose, deliveryMethod: request.deliveryMethod ?? "ONLINE" };
    } else {
      requireValue(typeof body.idempotencyKey === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(body.idempotencyKey), "Reopen the certificate form and try again.");
      const existing = Object.values(entities.certificates).find(row => row.localCreationKey === body.idempotencyKey);
      if (existing) {
        requireValue(existing.patient.id === body.patientId && existing.appointment?.id === (body.appointmentId || undefined) && existing.purpose === body.purpose.trim() && existing.deliveryMethod === body.deliveryMethod, "This creation key was already used for different certificate details.");
        return { data: { certificateId: existing.id, reused: true, deliveryMethod: existing.deliveryMethod }, changed: [] };
      }
    }
    const context = rowContext(account, details), id = crypto.randomUUID();
    const draft = createCertificateDraft({ template: "PATIENT_SCOPE_V1" }); draft.issueDate = hospitalClock(new Date(now)).date;
    entities.editors[id] = { context, draft, signature: clone(account.signature ?? null), revision: 0, status: "DRAFT", versions: [], offlinePending: true };
    const visit = entities.appointments[context.appointmentId] ?? patients(account).find(row => row.id === context.patientId)?.visits?.find(row => row.id === context.appointmentId);
    entities.certificates[id] = { id, status: "DRAFT", revision: 0, canDeleteDraft: true, purpose: context.purpose, deliveryMethod: context.deliveryMethod, requestId,
      patient: { id: context.patientId, name: context.patientName }, appointment: visit ? { id: visit.id, appointmentDate: visit.appointmentDate, startTime: visit.startTime, bookingPath: visit.bookingPath } : null,
      createdAt: now, updatedAt: now, issuedAt: null, certificateNumber: null, documentAvailable: false, payment: null, localCreationKey: body.idempotencyKey, offlinePending: true };
    action.localId = id; action.localIds.certificateId = id;
    return { data: { certificateId: id, reused: false, deliveryMethod: context.deliveryMethod }, changed: [`certificate:${id}`] };
  }
  const id = path.split("/")[3], { editor, row } = editable(account, id, body.revision);
  if (kind === "certificateDelete") {
    requireValue(row.canDeleteDraft === true && !editor.versions.length && !row.documentAvailable, "Only an unfinished draft can be deleted.");
    delete entities.editors[id]; delete entities.certificates[id];
    return { data: { certificateId: id, message: "Draft deleted on this device. It will sync when connected." }, changed: [`certificate:${id}`] };
  }
  const draft = validateDraft(body.draft, now, kind === "certificateFinish");
  if (kind === "certificateFinish") {
    requireValue(body.confirmed === true && account.signature?.dataUrl && editor.context.licenseNumber.trim() && editor.context.specialization.trim(), "Review the certificate, doctor details, and saved signature before finishing.");
    const number = `LOCAL-${action.id.toUpperCase()}`;
    Object.assign(editor, { draft, signature: clone(account.signature), context: { ...editor.context, canEdit: false }, revision: editor.revision + 1, status: "READY_FOR_RELEASE", offlinePending: true,
      versions: [{ id: action.id, certificateNumber: number, createdAt: now }] });
    Object.assign(row, { revision: editor.revision, status: editor.status, updatedAt: now, certificateNumber: number, documentAvailable: true, canDeleteDraft: false, offlinePending: true });
    return { data: { certificateId: id, status: editor.status, certificate: { id, certificateNumber: number, verificationUrl: null }, message: "Saved on this device. Verification and delivery will be available after syncing." }, changed: [`certificate:${id}`] };
  }
  Object.assign(editor, { draft, signature: clone(account.signature ?? null), revision: editor.revision + 1, offlinePending: true });
  Object.assign(row, { revision: editor.revision, updatedAt: now, offlinePending: true });
  return { data: clone(editor), changed: [`certificate:${id}`] };
}

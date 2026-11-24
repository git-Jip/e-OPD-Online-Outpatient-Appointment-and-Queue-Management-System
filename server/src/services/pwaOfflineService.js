import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma, rootPrisma } from "../config/prisma.js";
import { operationContext } from "../config/operationContext.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { isSerializationConflict } from "../common/utils/transaction.js";
import * as clinic from "../controllers/doctorModuleController.js";
import * as staff from "../controllers/staffController.js";
import * as staffOperations from "../controllers/staffOperationsController.js";
import * as certificates from "../controllers/medicalCertificateController.js";
import { getNotifications } from "../controllers/notificationController.js";
import { getSpecializations } from "../controllers/doctorSpecializationController.js";
import { getDoctorSignature, saveDoctorSignature } from "./doctorSignatureService.js";
import * as concerns from "../controllers/doctorConcernController.js";
import { getOwnedDoctorPicture, pictureContents } from "./doctorPictureService.js";
import { doctorPictureMetadata } from "./doctorPicturePresentation.js";
import { completeSavedDoctorConsultation } from "./doctorOfflineCompletionService.js";

const personnel = ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"];
const hours = 12 * 60 * 60 * 1000;
const uuid = z.string().uuid();
const actionSchema = z.object({
  id: uuid, method: z.enum(["POST", "PATCH", "PUT", "DELETE"]), url: z.string().min(1).max(250),
  data: z.record(z.string(), z.unknown()).default({}), createdAt: z.string().datetime(),
  baseVersion: z.string().max(64).optional(),
  localId: z.string().max(150).optional(),
  localIds: z.record(z.string(), z.string().max(150)).optional(),
  dependsOn: z.array(uuid).max(50).default([]),
});
const bootstrapSchema = z.object({ deviceId: uuid });
const syncSchema = z.object({ grantToken: z.string().max(5000), action: actionSchema });
const canonical = value => JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() :
  item && typeof item === "object" && !Array.isArray(item) && !(item instanceof Date)
    ? Object.keys(item).sort().reduce((result, key) => { result[key] = item[key]; return result; }, {}) : item);
const digest = value => crypto.createHash("sha256").update(canonical(value)).digest("hex");
const json = value => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item));

async function actorScope(auth, database = prisma) {
  const user = await database.user.findUnique({ where: { id: auth.userId }, include: { role: true } });
  if (!user || user.status !== "ACTIVE" || user.deletedAt || user.personnelPasswordSetupRequired || !user.role.isActive || user.role.code !== auth.role || !personnel.includes(auth.role))
    throw new AppError("Offline work is available only to active hospital personnel.", 403);
  const requiredPermission = auth.role === "OPD_STAFF" ? "OPD_OPERATIONS_ACCESS" : "DOCTOR_MODULE_ACCESS";
  if (!await database.rolePermission.findFirst({ where: { roleId: user.roleId, permission: { code: requiredPermission } } }))
    throw new AppError("Your current permissions do not allow this work.", 403);
  let doctorId = null;
  if (auth.role === "DOCTOR") {
    doctorId = (await database.doctor.findUnique({ where: { userId: user.id }, select: { id: true } }))?.id;
  } else if (auth.role === "DOCTOR_SECRETARY") {
    const secretary = await database.doctorSecretary.findUnique({ where: { userId: user.id }, select: { assignedDoctorId: true, isActive: true } });
    if (secretary?.isActive) doctorId = secretary.assignedDoctorId;
  } else {
    const profile = await database.oPDStaff.findUnique({ where: { userId: user.id }, select: { isActive: true } });
    if (!profile?.isActive) throw new AppError("Your staff profile is inactive.", 403);
  }
  if (auth.role !== "OPD_STAFF" && !doctorId) throw new AppError("Your assigned clinic is unavailable.", 403);
  const sessionId = auth.authSessionId ?? (env.NODE_ENV === "test" ? `test:${auth.userId}` : null);
  if (!sessionId) throw new AppError("Sign in online before using offline work.", 403);
  return { userId: user.id, role: auth.role, doctorId, sessionId, email: user.email,
    hash: digest({ userId: user.id, role: auth.role, doctorId, sessionId, permission: requiredPermission }) };
}

function requestFor(original, { data = {}, params = {}, query = {} } = {}) {
  return { auth: original.auth, body: data, params, query, ip: original.ip, protocol: original.protocol,
    hostname: original.hostname, get: name => original.get?.(name), headers: original.headers ?? {} };
}
async function invoke(handler, request) {
  let status = 200, data;
  const response = { status(value) { status = value; return this; }, json(value) { data = json(value); return this; },
    set() { return this; }, type() { return this; } };
  await handler(request, response);
  if (data === undefined) throw new Error("The offline operation did not return a JSON response.");
  return { status, data };
}

const definitions = [
  ["POST", /^\/doctor\/appointments\/([^/]+)\/offline-completion$/, ["DOCTOR"], async (req, res) => {
    res.json({ appointment: await completeSavedDoctorConsultation(req.auth.userId, req.params.id, req.body) });
  }, "appointment"],
  ["POST", /^\/doctor\/managed-concerns$/, ["DOCTOR_SECRETARY"], concerns.createManagedConcern, null],
  ["PUT", /^\/doctor\/managed-concerns\/([^/]+)$/, ["DOCTOR_SECRETARY"], concerns.updateManagedConcern, "concern"],
  ["DELETE", /^\/doctor\/managed-concerns\/([^/]+)$/, ["DOCTOR_SECRETARY"], concerns.removeManagedConcern, "concern"],
  ["POST", /^\/staff\/walk-ins$/, ["OPD_STAFF"], staff.createWalkIn, null],
  ["POST", /^\/staff\/reports$/, ["OPD_STAFF"], staffOperations.generateReport, null],
  ["POST", /^\/doctor\/walk-ins$/, ["DOCTOR_SECRETARY"], clinic.createSecretaryWalkIn, null],
  ["PATCH", /^\/doctor\/queues\/([^/]+)\/status$/, ["DOCTOR_SECRETARY"], clinic.callQueue, "queue"],
  ["PATCH", /^\/doctor\/queue-sessions\/([^/]+)\/status$/, ["DOCTOR_SECRETARY"], clinic.updateQueueSession, "queueSession"],
  ["POST", /^\/doctor\/priority-requests$/, ["DOCTOR_SECRETARY"], clinic.addPriorityRequest, null],
  ["PATCH", /^\/doctor\/priority-requests\/([^/]+)\/verify$/, ["DOCTOR_SECRETARY"], clinic.verifyPriority, "priorityRequest"],
  ["POST", /^\/doctor\/appointments\/([^/]+)\/call$/, ["DOCTOR_SECRETARY"], clinic.callAppointmentPatient, "appointment"],
  ["PATCH", /^\/doctor\/appointments\/([^/]+)\/cancel$/, ["DOCTOR_SECRETARY", "DOCTOR"], clinic.cancelAppointment, "appointment"],
  ["PATCH", /^\/doctor\/appointments\/([^/]+)\/diagnosis$/, ["DOCTOR"], clinic.saveAppointmentDiagnosis, "appointment"],
  ["POST", /^\/doctor\/appointments\/([^/]+)\/payment$/, ["DOCTOR_SECRETARY"], clinic.savePayment, "appointment"],
  ["POST", /^\/doctor\/medical-requests\/([^/]+)\/payment$/, ["DOCTOR_SECRETARY"], clinic.saveMedicalRequestPayment, "medicalRequest"],
  ["PATCH", /^\/doctor\/payments\/([^/]+)\/verify$/, ["DOCTOR_SECRETARY"], clinic.reviewPayment, "payment"],
  ["POST", /^\/doctor\/certificates$/, ["DOCTOR"], certificates.createCertificate, null],
  ["POST", /^\/doctor\/certificates\/from-request\/([^/]+)$/, ["DOCTOR"], certificates.fromRequest, "medicalRequest"],
  ["PUT", /^\/doctor\/certificates\/([^/]+)$/, ["DOCTOR"], certificates.saveCertificateDraft, "certificate"],
  ["DELETE", /^\/doctor\/certificates\/([^/]+)$/, ["DOCTOR"], certificates.deleteCertificateDraft, "certificate"],
  ["POST", /^\/doctor\/certificates\/([^/]+)\/finalize$/, ["DOCTOR"], certificates.finishCertificate, "certificate"],
  ["PUT", /^\/doctor\/profile\/signature$/, ["DOCTOR"], async (req, res) => {
    const dataUrl = z.string().max(3_000_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).parse(req.body.dataUrl);
    const buffer = Buffer.from(dataUrl.split(",")[1], "base64");
    res.json(await saveDoctorSignature({ actorUserId: req.auth.userId, ipAddress: req.ip, userAgent: req.get("user-agent") }, { buffer, mimetype: "image/png", size: buffer.length }));
  }, "signature"],
];

function definitionFor(action, scope) {
  const url = action.url.replace(/^\/api(?=\/)/, "");
  const definition = definitions.find(([method, pattern]) => method === action.method && pattern.test(url));
  if (!definition || !definition[2].includes(scope.role)) throw new AppError("This action requires an online connection or a different role.", 403);
  const match = url.match(definition[1]);
  const id = match[1] ? uuid.parse(match[1]) : definition[4] === "signature" ? scope.doctorId : null;
  if (url.endsWith("/walk-ins") && (action.data.invitePatient || action.data.inviteEmail))
    throw new AppError("Save the visit without an invitation. Send the email when you are online.", 409);
  if (/\/(payment|verify)$/.test(url) && action.data.method && action.data.method !== "CASH")
    throw new AppError("Online payments cannot be recorded as offline cash.", 409);
  return { url, handler: definition[3], kind: definition[4], id };
}

const models = { concern: "doctorConcernOption", appointment: "appointment", queue: "queue", queueSession: "queueSession", payment: "paymentRecord", priorityRequest: "priorityRequest", certificate: "medicalCertificate", medicalRequest: "medicalRequest", signature: "doctor" };
async function versionRecord(kind, id, scope, database = prisma) {
  const model = models[kind];
  const record = await database[model].findUnique({ where: { id }, ...(kind === "appointment" ? { include: { queue: true, priorityRequest: true, paymentRecord: { include: { lineItems: true } } } } : kind === "medicalRequest" ? { include: { paymentRecord: { include: { lineItems: true } } } } : {}) });
  if (!record) throw new AppError("This record is no longer available. Review the saved offline action.", 409);
  let doctorId = record.doctorId;
  if (kind === "signature") doctorId = record.id;
  if (kind === "queue") doctorId = (await database.queueSession.findUnique({ where: { id: record.queueSessionId } }))?.doctorId;
  if (["payment", "priorityRequest", "medicalRequest"].includes(kind)) {
    if (!doctorId && record.appointmentId) doctorId = (await database.appointment.findUnique({ where: { id: record.appointmentId } }))?.doctorId;
    if (!doctorId && record.medicalRequestId) {
      const request = await database.medicalRequest.findUnique({ where: { id: record.medicalRequestId }, include: { appointment: true } });
      doctorId = request?.doctorId ?? request?.appointment?.doctorId;
    }
    if (!doctorId && record.queueEntryId) doctorId = (await database.queue.findUnique({ where: { id: record.queueEntryId }, include: { queueSession: true } }))?.queueSession.doctorId;
  }
  if (scope.doctorId && doctorId !== scope.doctorId) throw new AppError("This record does not belong to your clinic.", 403);
  return { record, hash: kind === "concern" ? record.updatedAt.toISOString() : digest(record) };
}

async function allVersions(scope, database = prisma) {
  const where = scope.doctorId ? { doctorId: scope.doctorId } : {};
  // Load each bounded collection together. Looking up every version separately
  // would make preparation and each replay issue thousands of database queries.
  const [appointments, sessions, certs, requests, doctor, concernOptions] = await Promise.all([
    database.appointment.findMany({ where, orderBy: { createdAt: "desc" }, take: 1000,
      include: { queue: true, priorityRequest: true, paymentRecord: { include: { lineItems: true } } } }),
    database.queueSession.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, include: { queues: true } }),
    scope.role === "DOCTOR" ? database.medicalCertificate.findMany({ where, take: 300 }) : [],
    scope.doctorId ? database.medicalRequest.findMany({
      where: { OR: [{ doctorId: scope.doctorId }, { appointment: { doctorId: scope.doctorId } }] }, take: 500,
      include: { paymentRecord: { include: { lineItems: true } }, appointment: { select: { doctorId: true } } },
    }) : [],
    scope.role === "DOCTOR" ? database.doctor.findUnique({ where: { id: scope.doctorId } }) : null,
    scope.role === "DOCTOR_SECRETARY" ? database.doctorConcernOption.findMany({ where }) : [],
  ]);
  const versions = {};
  const add = (kind, record) => { if (record) versions[`${kind}:${record.id}`] = digest(record); };
  const addPayment = payment => {
    if (!payment) return;
    const { lineItems: _lineItems, ...record } = payment;
    add("payment", record);
  };
  for (const a of appointments) {
    add("appointment", a);
    addPayment(a.paymentRecord); add("priorityRequest", a.priorityRequest);
  }
  for (const s of sessions) {
    const { queues, ...record } = s;
    add("queueSession", record);
    for (const q of queues) add("queue", q);
  }
  for (const c of certs) add("certificate", c);
  for (const r of requests) {
    const { appointment, ...record } = r;
    if ((record.doctorId ?? appointment?.doctorId) !== scope.doctorId)
      throw new AppError("This record does not belong to your clinic.", 403);
    add("medicalRequest", record); addPayment(record.paymentRecord);
  }
  add("signature", doctor);
  for (const concern of concernOptions) versions[`concern:${concern.id}`] = concern.updatedAt.toISOString();
  return versions;
}

async function snapshotResponses(original, scope) {
  const today = getBusinessDateText();
  const entries = scope.role === "OPD_STAFF" ? [
    ["/staff/profile", {}, staff.getProfile], ["/staff/doctors", {}, staff.getDoctors],
    ["/staff/patients", {}, staff.findPatients], ["/staff/appointments", { limit: "300" }, staff.getAppointments],
    ["/staff/patients", { summary: "true" }, staff.findPatients],
    ["/staff/visit-monitor/queues", { date: today }, staff.getVisitMonitorQueues],
    ["/staff/payments", { page: "1", pageSize: "50" }, staffOperations.getPayments],
    ["/staff/reports", { page: "1", pageSize: "50" }, staffOperations.getReports],
  ] : [
    ["/doctor/profile", {}, clinic.getProfile], ["/doctor/schedules", {}, clinic.getSchedules],
    ["/doctor/unavailability", {}, clinic.getUnavailability], ["/doctor/appointments", {}, clinic.getAppointments],
    ["/doctor/patients", {}, clinic.getPatients], ["/doctor/medical-requests", {}, clinic.getMedicalRequests],
    ["/doctor/patients", { records: "COMPLETED", summary: "true" }, clinic.getPatients],
    ...(scope.role === "DOCTOR_SECRETARY" ? [
      ["/doctor/price-rules", {}, clinic.getActivePriceRules], ["/doctor/payments", {}, clinic.getPayments],
      ["/doctor/managed-price-rules", {}, clinic.getManagedPriceRules],
      ["/doctor/managed-concerns", {}, concerns.getManagedConcerns],
      ["/doctor/priority-requests", {}, clinic.getPriorityRequests],
    ] : [
      ["/doctor/certificates/patients", { pageSize: "50" }, certificates.getCertificateVisits],
      ["/doctor/certificates", {}, certificates.getCertificates],
      ["/doctor/profile/signature", {}, async (req, res) => res.json(await getDoctorSignature(req.auth.userId))],
      ["/doctor/profile/picture", {}, async (req, res) => res.json(await getOwnedDoctorPicture(req.auth.userId))],
    ]),
  ];
  entries.push(["/notifications", {}, getNotifications], ["/doctor-specializations", {}, getSpecializations]);
  const responses = [];
  for (const [url, params, handler] of entries) {
    const response = await invoke(handler, requestFor(original, { query: params }));
    responses.push({ url, params, data: response.data });
  }
  // Schedule/availability endpoints normally resolve a single date. Include the
  // original recurring schedule rows to let the device derive its calendar.
  const doctorWhere = scope.doctorId ? { id: scope.doctorId } : { user: { status: "ACTIVE", deletedAt: null } };
  const doctors = await prisma.doctor.findMany({ where: doctorWhere, select: {
    id: true, firstName: true, middleName: true, lastName: true, suffix: true, specialization: true,
    subSpecialization: true, roomNumber: true, isAcceptingAppointments: true,
    schedules: true, scheduleExceptions: true,
    profilePicture: true, profilePictureRevision: true,
    ...(scope.role === "OPD_STAFF" ? { concernOptions: {
      where: { isActive: true, doctor: { user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } } } },
      orderBy: [{ label: "asc" }, { id: "asc" }],
      select: { id: true, label: true, updatedAt: true },
    } } : {}),
  } });
  const preparedDoctors = [];
  for (const { concernOptions, ...doctor } of doctors) {
    if (scope.role === "OPD_STAFF") {
      responses.push({ url: `/staff/doctors/${doctor.id}/concerns`, params: {}, data: {
        concerns: concernOptions.map(option => ({ ...option, updatedAt: option.updatedAt.toISOString() })),
      } });
    }
    if (scope.doctorId && doctor.profilePicture) {
      try {
        const data = await pictureContents(doctor);
        responses.push({ url: `/doctors/${doctor.id}/picture`, params: { revision: String(doctor.profilePictureRevision) }, data });
      } catch {
        // Optional images must not block offline preparation for clinical work.
        console.error("Unable to prepare a doctor profile picture.", { doctorId: doctor.id });
      }
    }
    preparedDoctors.push({ ...doctor, profilePicture: doctorPictureMetadata(doctor) });
  }
  const sessions = await prisma.queueSession.findMany({
    where: { ...(scope.doctorId ? { doctorId: scope.doctorId } : {}), queueDate: new Date(`${today}T00:00:00.000Z`) },
    select: { id: true, doctorId: true, queueDate: true, status: true, lastIssuedNumber: true,
      currentlyServingNumber: true, regularCallsSincePriority: true, scheduleQueueOrder: true, closedAt: true },
  });
  return { responses, doctors: preparedDoctors, sessions };
}

export async function preparePwaOffline(original, rawInput) {
  const input = bootstrapSchema.parse(rawInput);
  const callbacks = { afterCommit: [], afterRollback: [] };
  let result;
  try {
    result = await rootPrisma.$transaction(transaction => operationContext.run({ transaction, ...callbacks }, async () => {
      // The displayed snapshot and its optimistic versions must describe the
      // same database state, even while another device updates the clinic.
      const scope = await actorScope(original.auth, transaction);
      const snapshot = await snapshotResponses(original, scope);
      const versions = await allVersions(scope, transaction);
      const issuedAt = new Date(), expiresAt = new Date(issuedAt.getTime() + hours);
      const device = await prisma.pwaOfflineDevice.create({ data: { deviceId: input.deviceId, actorUserId: scope.userId,
    sessionId: scope.sessionId, roleCode: scope.role, scopeHash: scope.hash, issuedAt, expiresAt } });
  const token = jwt.sign({ purpose: "device-pwa-offline-v1", grantId: device.id, sub: scope.userId, deviceId: input.deviceId,
    role: scope.role, sessionId: scope.sessionId, scopeHash: scope.hash }, env.JWT_SECRET,
    { expiresIn: "12h", audience: "eopd-pwa-replay", issuer: "eopd" });
      return { grant: { token, expiresAt: expiresAt.toISOString(), issuedAt: issuedAt.toISOString(), userId: scope.userId,
    deviceId: input.deviceId, role: scope.role, sessionId: scope.sessionId, doctorId: scope.doctorId },
        user: { id: scope.userId, role: scope.role, email: scope.email }, snapshot: { ...snapshot, versions, preparedAt: issuedAt.toISOString() } };
    }), { isolationLevel: "Serializable", timeout: 60000, maxWait: 10000 });
  } catch (error) {
    for (const callback of callbacks.afterRollback) await callback().catch(() => {});
    if (isSerializationConflict(error)) throw new AppError("The clinic changed while preparing offline access. Preparation will retry.", 503);
    throw error;
  }
  for (const callback of callbacks.afterCommit) void Promise.resolve().then(callback).catch(() => {});
  return result;
}

async function verifyGrant(token, scope, database = prisma) {
  let payload;
  // Expiry bounds offline capture, not the first opportunity to reconnect.
  // Current online identity/MFA is still required by the API middleware.
  try { payload = jwt.verify(token, env.JWT_SECRET, { audience: "eopd-pwa-replay", issuer: "eopd", ignoreExpiration: true }); }
  catch { throw new AppError("This device's offline authorization is invalid.", 403); }
  if (payload.purpose !== "device-pwa-offline-v1" || payload.sub !== scope.userId || payload.role !== scope.role ||
      payload.sessionId !== scope.sessionId || payload.scopeHash !== scope.hash)
    throw new AppError("The signed-in account or assigned clinic changed. Keep the saved work for review.", 403);
  const grant = await database.pwaOfflineDevice.findUnique({ where: { id: payload.grantId } });
  if (!grant || grant.revokedAt || grant.actorUserId !== scope.userId || grant.deviceId !== payload.deviceId || grant.scopeHash !== scope.hash)
    throw new AppError("This device's offline authorization was revoked.", 403);
  return grant;
}

async function mappingsFor(action, response, database) {
  const values = { ...response.data, ...(response.data.certificate ? { certificateId: response.data.certificate.id } : {}),
    paymentId: response.data.payment?.id, priorityRequestId: response.data.request?.id, concernId: response.data.concern?.id,
    queueId: response.data.queue?.id, queueSessionId: response.data.session?.id };
  const appointmentId = response.data.appointmentId ?? response.data.appointment?.id;
  if (appointmentId) {
    const appointment = await database.appointment.findUnique({ where: { id: appointmentId }, include: { queue: true, priorityRequest: true } });
    if (appointment) Object.assign(values, { appointmentId, patientId: appointment.patientId, queueId: appointment.queue?.id,
      queueSessionId: appointment.queue?.queueSessionId, priorityRequestId: appointment.priorityRequest?.id });
  }
  const mapping = {};
  for (const [field, local] of Object.entries(action.localIds ?? {})) if (typeof values[field] === "string") mapping[local] = values[field];
  if (action.localId) {
    const id = values.concernId ?? values.certificateId ?? values.appointmentId ?? response.data.request?.id ?? response.data.queue?.id;
    if (id) mapping[action.localId] = id;
  }
  return mapping;
}

async function inspectCommandTarget(command, action, scope, grant, database) {
  if (!command.kind) return;
  const current = await versionRecord(command.kind, command.id, scope, database);
  const dependencies = action.dependsOn.length ? await database.pwaOfflineAction.findMany({ where: {
    id: { in: action.dependsOn }, deviceGrantId: grant.id, state: "APPLIED",
  } }) : [];
  const derived = dependencies.some(row => row.response.versions?.[`${command.kind}:${command.id}`] === current.hash);
  if (action.baseVersion !== current.hash && !derived)
    throw new AppError("This record changed after it was saved on this device. Review both versions before applying this action.", 409);
  const payment = command.kind === "payment" ? current.record : current.record.paymentRecord;
  if ((command.url.endsWith("/payment") || command.kind === "payment") && payment &&
    (payment.method !== "CASH" || payment.paymongoCheckoutSessionId || payment.paymongoQrGeneratedAt || payment.gatewayOperationToken ||
     await database.paymentCheckoutSession.count({ where: { paymentId: payment.id, reconciliationStatus: "PENDING" } })))
    throw new AppError("This bill has online-payment activity. Review it online before recording cash.", 409);
}

async function validateDependencies(action, scope, database) {
  if (!action.dependsOn.length) return;
  const applied = await database.pwaOfflineAction.count({ where: {
    id: { in: [...new Set(action.dependsOn)] }, state: "APPLIED",
    device: { actorUserId: scope.userId },
  } });
  if (applied !== new Set(action.dependsOn).size)
    throw new AppError("An earlier saved action has not synchronized. Keep this action until the earlier work is resolved.", 409);
}

async function existingReceipt(database, action, grant, payloadHash) {
  const receipt = await database.pwaOfflineAction.findUnique({ where: { id: action.id } });
  if (!receipt) return null;
  if (receipt.deviceGrantId !== grant.id || receipt.payloadHash !== payloadHash)
    throw new AppError("This saved action identifier was already used for different work.", 409);
  return receipt.response;
}

export async function synchronizePwaAction(original, rawInput) {
  const { grantToken, action } = syncSchema.parse(rawInput);
  const scope = await actorScope(original.auth);
  const grant = await verifyGrant(grantToken, scope);
  const capturedAt = new Date(action.createdAt), receivedAt = new Date();
  if (capturedAt < grant.issuedAt || capturedAt > grant.expiresAt || capturedAt > receivedAt || receivedAt - grant.expiresAt > 7 * 24 * hours / 12)
    throw new AppError("This action was created outside this device's authorized offline period. Keep it for review.", 409);
  const payloadHash = digest(action);
  const known = await existingReceipt(prisma, action, grant, payloadHash);
  if (known) return known;
  let command;
  const callbacks = { afterCommit: [], afterRollback: [] };
  let result;
  try {
    result = await rootPrisma.$transaction(async transaction => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${action.id}, 0))`;
      const prior = await existingReceipt(transaction, action, grant, payloadHash);
      if (prior) return prior;
      const currentScope = await actorScope(original.auth, transaction);
      if (currentScope.hash !== scope.hash) throw new AppError("Your assigned clinic changed. Keep the saved work for review.", 403);
      await verifyGrant(grantToken, scope, transaction);
      await validateDependencies(action, scope, transaction);
      command = definitionFor(action, scope);
      await inspectCommandTarget(command, action, scope, grant, transaction);
      const beforeVersions = await allVersions(scope, transaction);
      const response = await operationContext.run({ transaction, capturedAt, pwaReplay: true, ...callbacks },
        () => invoke(command.handler, requestFor(original, { data: action.data, params: command.id ? { id: command.id } : {} })));
      const mapping = await mappingsFor(action, response, transaction);
      // Only versions changed by this operation can authorize dependent work.
      // Returning every record here would let an unrelated dependency mask a
      // concurrent edit to the next action's target.
      const afterVersions = await allVersions(scope, transaction);
      const versions = Object.fromEntries(Object.entries(afterVersions).filter(([key, hash]) => beforeVersions[key] !== hash));
      const applied = { status: "applied", actionId: action.id, response, mapping, versions };
      await transaction.pwaOfflineAction.create({ data: { id: action.id, deviceGrantId: grant.id, payloadHash, state: "APPLIED",
        response: json(applied), capturedAt, receivedAt } });
      await transaction.auditTrail.create({ data: { actorUserId: scope.userId, action: "PWA_OFFLINE_ACTION_SYNCHRONIZED", entityType: "PWA_OFFLINE_ACTION",
        entityId: action.id, newValues: { capturedAt: action.createdAt, receivedAt: receivedAt.toISOString(), deviceId: grant.deviceId, method: action.method, url: command.url } } });
      return applied;
    }, { isolationLevel: "Serializable", timeout: 60000, maxWait: 10000 });
  } catch (error) {
    for (const callback of callbacks.afterRollback) await callback().catch(() => {});
    if (isSerializationConflict(error)) throw new AppError("The clinic changed while saved work was being synchronized. Retry safely.", 503);
    if (![400, 404, 409, 422].includes(error.statusCode) && error.name !== "ZodError") throw error;
    const conflict = { status: "conflict", actionId: action.id, response: { status: error.statusCode ?? 400,
      data: { message: error.name === "ZodError" ? "The saved action needs corrected information." : error.message, details: error.details ?? null } } };
    return rootPrisma.$transaction(async transaction => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${action.id}, 0))`;
      const previous = await existingReceipt(transaction, action, grant, payloadHash);
      if (previous) return previous;
      await transaction.pwaOfflineAction.create({ data: { id: action.id, deviceGrantId: grant.id, payloadHash, state: "CONFLICT", response: conflict, capturedAt, receivedAt } });
      return conflict;
    });
  }
  for (const callback of callbacks.afterCommit) void Promise.resolve().then(callback).catch(() => {});
  return result;
}

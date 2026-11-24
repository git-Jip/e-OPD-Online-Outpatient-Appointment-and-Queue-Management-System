import {
  approveRecordClaimSchema,
  createPriorityRequestSchema,
  escalateRecordClaimSchema,
  archivePatientSchema,
  attendanceReviewReasonSchema,
  patientSearchSchema,
  pendingClaimParamsSchema,
  recordClaimQuerySchema,
  recordLinkQuerySchema,
  reviewDuplicateFlagSchema,
  rejectRecordClaimSchema,
  priorityQuerySchema,
  queueQuerySchema,
  queueSessionStatusSchema,
  queueStatusSchema,
  staffAppointmentQuerySchema,
  staffVisitDateQuerySchema,
  staffVisitMonitorQueueQuerySchema,
  staffDoctorQuerySchema,
  staffScheduleQuerySchema,
  staffIdSchema,
  staffProfileSchema,
  verifyPrioritySchema,
  walkInRegistrationSchema,
} from "../common/validators/staffSchemas.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { prisma } from "../config/prisma.js";
import {
  createPriorityRequest,
  listPriorityRequests,
  listQueueSessions,
  listStaffAppointments,
  listStaffVisitDates,
  listStaffVisitMonitorQueues,
  listStaffDoctors,
  getStaffProfileForUser,
  registerWalkIn,
  searchPatients,
  updateQueueEntryStatus,
  updateQueueSessionStatus,
  updateStaffProfile,
  verifyPriorityRequest,
} from "../services/staffService.js";
import { auditSensitiveAccess, requestAuditContext } from "../services/auditService.js";
import { resolveClientOrigin } from "../config/allowedOrigin.js";
import {
  archivePatient,
  restorePatient,
} from "../services/patientArchiveService.js";
import { listDuplicateFlags } from "../services/patientMatchService.js";
import { completeAccountPairing } from "../services/patientAccountConnectionService.js";
import {
  escalateRecordClaim,
  listRecordClaims,
  listPendingRecordClaimsForTarget,
  rejectRecordClaim,
} from "../services/patientRecordClaimService.js";
import { listRecordLinks, reviewDuplicateFlag } from "../services/recordLinkInboxService.js";
import { listStaffSchedules } from "../services/staffScheduleService.js";
import { canonicalPatientId } from "../services/patientDirectoryRecordsService.js";
import {
  excusePatientNoShow,
  getPatientAttendanceReview,
  liftPatientBookingRestriction,
} from "../services/patientAttendanceService.js";

export async function getRecordLinks(req, res) {
  res.json(await listRecordLinks(recordLinkQuerySchema.parse(req.query)));
}

export async function reviewDuplicateFlagRequest(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const input = reviewDuplicateFlagSchema.parse(req.body);
  res.json({ item: await reviewDuplicateFlag(requestAuditContext(req), id, input) });
}

export async function escalateRecordClaimRequest(req, res) {
  const { id, claimId } = pendingClaimParamsSchema.parse(req.params);
  const { reason } = escalateRecordClaimSchema.parse(req.body);
  const result = await escalateRecordClaim(requestAuditContext(req), claimId, reason, id);
  res.status(result.alreadyEscalated ? 200 : 202).json({
    message: result.alreadyEscalated ? "This request was already escalated." : "Request escalated to administrators.",
  });
}

export async function getProfile(req, res) {
  const profile = await getStaffProfileForUser(req.auth.userId);
  res.json({ profile });
}

export async function updateProfile(req, res) {
  const input = staffProfileSchema.parse(req.body);
  const profile = await updateStaffProfile(req.auth.userId, input);
  res.json({ message: "Profile updated successfully.", profile });
}

export async function getDoctors(req, res) {
  const query = staffDoctorQuerySchema.parse(req.query);
  const doctors = await listStaffDoctors(query);
  res.json({ doctors });
}

export async function getSchedules(req, res) {
  res.json(await listStaffSchedules(staffScheduleQuerySchema.parse(req.query)));
}

export async function findPatients(req, res) {
  const { search, doctorId, view, pageSize, cursor, summary } = patientSearchSchema.parse(req.query);
  const result = await searchPatients(search, view, { doctorId, pageSize, cursor, summary });
  if (summary === "true") return res.json(result);
  await auditSensitiveAccess(req, "PATIENT", (pageSize ? result.patients : result).map(patient => patient.id));
  res.json(pageSize ? result : { patients: result });
}

export async function archivePatientRecord(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { reason } = archivePatientSchema.parse(req.body);
  const archive = await archivePatient(requestAuditContext(req), id, reason);
  res.status(201).json({ message: "Patient archived.", archive });
}

export async function restorePatientRecord(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  await restorePatient(requestAuditContext(req), id);
  res.json({ message: "Patient restored." });
}

async function requireAttendancePatient(database, id) {
  const patientId = await canonicalPatientId(id, database);
  if (!patientId) throw new AppError("Patient record not found.", 404);
  return patientId;
}

export async function reviewPatientAttendance(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const patientId = await requireAttendancePatient(prisma, id);
  const review = await getPatientAttendanceReview(prisma, patientId);
  await auditSensitiveAccess(req, "PATIENT", [patientId], "PATIENT_ATTENDANCE_VIEWED");
  res.json(review);
}

export async function correctPatientAttendance(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { id: appointmentId } = staffIdSchema.parse({ id: req.params.appointmentId });
  const { reason } = attendanceReviewReasonSchema.parse(req.body);
  const review = await runSerializableTransaction(prisma, async (transaction) => {
    const patientId = await requireAttendancePatient(transaction, id);
    const corrected = await excusePatientNoShow(transaction, {
      patientId, appointmentId, reason, actorUserId: req.auth.userId,
    });
    if (!corrected) throw new AppError("This no-show record is no longer available to correct. Refresh the patient record.", 409);
    return getPatientAttendanceReview(transaction, patientId);
  });
  res.json(review);
}

export async function liftPatientAttendanceRestriction(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { id: restrictionId } = staffIdSchema.parse({ id: req.params.restrictionId });
  const { reason } = attendanceReviewReasonSchema.parse(req.body);
  const review = await runSerializableTransaction(prisma, async (transaction) => {
    const patientId = await requireAttendancePatient(transaction, id);
    await liftPatientBookingRestriction(transaction, {
      patientId, restrictionId, reason, actorUserId: req.auth.userId,
    });
    return getPatientAttendanceReview(transaction, patientId);
  });
  res.json(review);
}

export async function createWalkIn(req, res) {
  const input = walkInRegistrationSchema.parse(req.body);
  const result = await registerWalkIn(
    req.auth.userId,
    input,
    resolveClientOrigin(req),
  );
  res.status(201).json({
    message: result.bookingPath === "APPOINTMENT"
      ? "Appointment confirmed successfully."
      : `Walk-in registered with queue number ${result.queueNumber}.`,
    ...result,
  });
}

export async function getAppointments(req, res) {
  const query = staffAppointmentQuerySchema.parse(req.query);
  const page = await listStaffAppointments(query);
  res.json(page);
}

export async function getVisitMonitorQueues(req, res) {
  const query = staffVisitMonitorQueueQuerySchema.parse(req.query);
  const sessions = await listStaffVisitMonitorQueues(query);
  res.json({ sessions });
}

export async function getVisitDates(req, res) {
  const query = staffVisitDateQuerySchema.parse(req.query);
  res.json({ dates: await listStaffVisitDates(query) });
}

// Keep an explicit denial for older clients that still show appointment actions.
export async function processAppointment() {
  throw new AppError("OPD staff can only view appointments.", 403);
}

export async function getQueues(req, res) {
  const query = queueQuerySchema.parse(req.query);
  const sessions = await listQueueSessions(query);
  res.json({ sessions });
}

export async function updateQueue(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { status } = queueStatusSchema.parse(req.body);
  if (status === "CALLED") {
    throw new AppError("Only the Secretary can call a patient.", 403);
  }
  const queue = await updateQueueEntryStatus(req.auth.userId, id, status);
  res.json({ message: "Queue status updated.", queue });
}

export async function updateQueueSession(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { status } = queueSessionStatusSchema.parse(req.body);
  const session = await updateQueueSessionStatus(
    req.auth.userId,
    id,
    status,
  );
  res.json({ message: "Queue session updated.", session });
}

export async function addPriorityRequest(req, res) {
  const input = createPriorityRequestSchema.parse(req.body);
  const request = await createPriorityRequest(req.auth.userId, input);
  res.status(201).json({
    message: "Priority request created for staff verification.",
    request,
  });
}

export async function getPriorityRequests(req, res) {
  const query = priorityQuerySchema.parse(req.query);
  const requests = await listPriorityRequests(query);
  res.json({ requests });
}

export async function verifyPriority(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const input = verifyPrioritySchema.parse(req.body);
  const request = await verifyPriorityRequest(
    req.auth.userId,
    id,
    input,
  );
  res.json({ message: "Priority request reviewed.", request });
}

export async function getRecordClaims(req, res) {
  const query = recordClaimQuerySchema.parse(req.query);
  const result = await listRecordClaims(query);
  res.json(query.pageSize ? result : { claims: result });
}

export async function approveRecordClaimRequest(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { pairingId, physicalIdChecked, reviewNote } = approveRecordClaimSchema.parse(req.body);
  const connection = await completeAccountPairing(
    requestAuditContext(req),
    pairingId,
    { physicalIdChecked, note: reviewNote, expectedLegacyClaimId: id },
  );
  res.json({
    message:
      "Identity confirmed. The hospital record is now linked to the patient's account.",
    connection,
  });
}

export async function getPendingRecordClaimsForPatient(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  res.json({ claims: await listPendingRecordClaimsForTarget(id) });
}

export async function refusePendingRecordClaimRequest(req, res) {
  const { id, claimId } = pendingClaimParamsSchema.parse(req.params);
  const { reviewNote } = rejectRecordClaimSchema.parse(req.body);
  const claim = await rejectRecordClaim(requestAuditContext(req), claimId, reviewNote, id);
  res.json({ message: "Pending request refused.", claim });
}

export async function rejectRecordClaimRequest(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { reviewNote } = rejectRecordClaimSchema.parse(req.body);
  const claim = await rejectRecordClaim(
    requestAuditContext(req),
    id,
    reviewNote,
  );
  res.json({ message: "Record link request rejected.", claim });
}

export async function getDuplicateFlags(_req, res) {
  const flags = await listDuplicateFlags();
  res.json({ flags });
}

import {
  bookAppointmentSchema,
  cancelAppointmentSchema,
  cancelMedicalRequestSchema,
  createMedicalRequestSchema,
  deletePatientMailboxSchema,
  idParamSchema,
  medicalRequestPriceQuerySchema,
  recordClaimFromProfileSchema,
  recordClaimMatchSchema,
  recordClaimTargetParamSchema,
  submitRecordClaimSchema,
  updatePatientProfileSchema,
} from "../common/validators/patientSchemas.js";
import {
  patientPaymentQuerySchema,
  submitPatientPaymentSchema,
  syncOnlinePaymentSchema,
} from "../common/validators/paymentSchemas.js";
import { resolveClientOrigin } from "../config/allowedOrigin.js";
import {
  bookPatientAppointment,
  cancelPatientAppointment,
  listPatientAppointments,
} from "../services/appointmentService.js";
import {
  getPatientProfileForUser,
  updatePatientProfile,
} from "../services/patientService.js";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";
import { deletePatientMailboxDocuments } from "../services/patientMailboxService.js";
import {
  dismissRecordClaim,
  findMyRecordClaimMatches,
  listMyRecordClaims,
  submitRecordClaim,
  submitRecordClaimFromProfile,
} from "../services/patientRecordClaimService.js";
import { getPatientQueues } from "../services/queueService.js";
import {
  cancelPatientMedicalRequest,
  createPatientMedicalRequest,
  getPatientMedicalRequestDocument,
  listMedicalRequestPriceRules,
  listPatientMedicalRequests,
  listPatientMedicalRequestVisits,
  markPatientMedicalRequestRead,
} from "../services/medicalRequestService.js";
import {
  createPatientPayMongoCheckout,
  listPatientPayments,
  syncPatientOnlinePayment,
  submitPatientPayment,
} from "../services/paymentService.js";

export async function getProfile(req, res) {
  const profile = await getPatientProfileForUser(req.auth.userId);
  res.json({ profile });
}

export async function updateProfile(req, res) {
  const input = updatePatientProfileSchema.parse(req.body);
  const profile = await updatePatientProfile(requestAuditContext(req), input);
  res.json({ message: "Profile updated successfully.", profile });
}

export async function getRecordClaims(req, res) {
  const claims = await listMyRecordClaims(req.auth.userId);
  res.json({ claims });
}

export async function createRecordClaim(req, res) {
  const input = submitRecordClaimSchema.parse(req.body);
  const claim = await submitRecordClaim(requestAuditContext(req), input);
  res.status(201).json({
    message: "Request received. Visit the OPD counter with your physical ID to connect your previous record.",
    claim,
  });
}

export async function getRecordClaimMatches(req, res) {
  const input = recordClaimMatchSchema.parse(req.body);
  const candidates = await findMyRecordClaimMatches(requestAuditContext(req), input);
  res.json({ candidates });
}

export async function createRecordClaimFromProfile(req, res) {
  const input = recordClaimFromProfileSchema.parse(req.body ?? {});
  const claim = await submitRecordClaimFromProfile(requestAuditContext(req), input);
  res.status(201).json({
    message: "Request received. Visit the OPD counter with your physical ID to connect your previous record.",
    claim,
  });
}

export async function removeRecordClaim(req, res) {
  const { targetPatientId } = recordClaimTargetParamSchema.parse(req.params);
  const claim = await dismissRecordClaim(
    requestAuditContext(req),
    targetPatientId,
  );
  res.json({ message: "Record set aside.", claim });
}

export async function getAppointments(req, res) {
  const appointments = await listPatientAppointments(req.auth.userId);
  res.json({ appointments });
}

export async function bookAppointment(req, res) {
  const input = bookAppointmentSchema.parse(req.body);
  const appointment = await bookPatientAppointment(req.auth.userId, input, req.file);
  res.status(201).json({
    message: appointment.queue
      ? `Clinic joined successfully. Queue number ${appointment.queue.queueNumber} was assigned.`
      : "Appointment confirmed successfully.",
    appointment,
  });
}

export async function cancelAppointment(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const { reason } = cancelAppointmentSchema.parse(req.body ?? {});
  const appointment = await cancelPatientAppointment(
    req.auth.userId,
    id,
    reason,
  );
  res.json({ message: "Appointment cancelled successfully.", appointment });
}

export async function getQueue(req, res) {
  const queues = await getPatientQueues(req.auth.userId);
  res.json({ queues });
}

export async function getPayments(req, res) {
  const query = patientPaymentQuerySchema.parse(req.query);
  const result = await listPatientPayments(req.auth.userId, query);
  res.json(query.page ? result : { payments: result });
}

export async function payPayment(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const input = submitPatientPaymentSchema.parse(req.body);
  const payment = await submitPatientPayment(req.auth.userId, id, input);
  res.json({
    message:
      input.method === "CASH"
        ? "Pay onsite selected."
        : "Payment choice updated.",
    payment,
  });
}

export async function createPayMongoCheckout(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const checkout = await createPatientPayMongoCheckout(
    req.auth.userId,
    id,
    resolveClientOrigin(req),
  );
  res.status(201).json({
    message: "Online checkout created.",
    checkout,
  });
}

export async function syncOnlinePayment(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const { checkoutHistoryId } = syncOnlinePaymentSchema.parse(req.body ?? {});
  const payment = await syncPatientOnlinePayment(
    req.auth.userId,
    id,
    checkoutHistoryId,
  );
  res.json({
    message: "Online payment status checked.",
    payment,
  });
}

export async function getMedicalRequests(req, res) {
  const requests = await listPatientMedicalRequests(req.auth.userId);
  res.json({ requests });
}

export async function deleteMailboxDocuments(req, res) {
  const { requestIds } = deletePatientMailboxSchema.parse(req.body);
  const result = await deletePatientMailboxDocuments(requestAuditContext(req), requestIds);
  res.json({ message: "Selected documents removed from your mailbox.", ...result });
}

export async function getMedicalRequestVisits(req, res) {
  const visits = await listPatientMedicalRequestVisits(req.auth.userId);
  res.json({ visits });
}

export async function getMedicalRequestPriceRules(req, res) {
  const { appointmentId } = medicalRequestPriceQuerySchema.parse(req.query);
  const priceRules = await listMedicalRequestPriceRules(req.auth.userId, appointmentId ?? null);
  res.json({ priceRules });
}

export async function createMedicalRequest(req, res) {
  const input = createMedicalRequestSchema.parse(req.body);
  const request = await createPatientMedicalRequest(req.auth.userId, input);
  res.status(201).json({
    message: "Medical request submitted successfully.",
    request,
  });
}

export async function cancelMedicalRequest(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const { reason } = cancelMedicalRequestSchema.parse(req.body ?? {});
  const request = await cancelPatientMedicalRequest(req.auth.userId, id, reason);
  res.json({ message: "Medical request cancelled successfully.", request });
}

export async function markMedicalRequestRead(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const request = await markPatientMedicalRequestRead(req.auth.userId, id);
  res.json({ message: "Medical request marked as read.", request });
}

export async function downloadMedicalRequestDocument(req, res) {
  const { id } = idParamSchema.parse(req.params);
  const document = await getPatientMedicalRequestDocument(req.auth.userId, id);
  await writeAuditTrail({ ...requestAuditContext(req), action: "MEDICAL_REQUEST_DOWNLOAD_STARTED", entityType: "MEDICAL_REQUEST", entityId: id });
  res.type(document.mimeType);
  res.attachment(document.fileName);
  res.send(document.body);
}

import {
  bookAppointmentSchema,
  cancelAppointmentSchema,
  cancelMedicalRequestSchema,
  createMedicalRequestSchema,
  idParamSchema,
  recordClaimTargetParamSchema,
  submitRecordClaimSchema,
  updatePatientProfileSchema,
} from "../common/validators/patientSchemas.js";
import {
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
import { requestAuditContext } from "../services/auditService.js";
import {
  dismissRecordClaim,
  listMyRecordClaims,
  submitRecordClaim,
} from "../services/patientRecordClaimService.js";
import { getPatientQueues } from "../services/queueService.js";
import {
  cancelPatientMedicalRequest,
  createPatientMedicalRequest,
  getPatientMedicalRequestDocument,
  listMedicalRequestPriceRules,
  listPatientMedicalRequests,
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
  const { targetPatientId } = submitRecordClaimSchema.parse(req.body);
  /* The identity comes from the profile the patient just filled in, not from
     the request: it is the only thing the counter can check an ID against, and
     it must be the same data the match was made on. */
  const input = updatePatientProfileSchema.parse(req.body);
  const claim = await submitRecordClaim(requestAuditContext(req), {
    ...input,
    targetPatientId,
  });
  res.status(201).json({
    message:
      "Request submitted. Bring a valid ID to the OPD counter so staff can confirm the record is yours.",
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
      : "Appointment request submitted successfully.",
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
  const payments = await listPatientPayments(req.auth.userId);
  res.json({ payments });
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

export async function getMedicalRequestPriceRules(req, res) {
  const priceRules = await listMedicalRequestPriceRules();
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
  res.type(document.mimeType);
  res.attachment(document.fileName);
  res.send(document.body);
}

import {
  cancelAppointmentsByDateSchema,
  doctorAppointmentDiagnosisSchema,
  doctorAppointmentQuerySchema,
  doctorCancellationSchema,
  doctorDiscountRuleSchema,
  doctorModuleIdSchema,
  archivePatientSchema,
  doctorPatientQuerySchema,
  doctorProfileSchema,
  doctorScheduleBatchSchema,
  doctorScheduleSchema,
  secretaryQueueNotificationSchema,
  secretaryPriorityQuerySchema,
  secretaryPriorityRequestSchema,
  secretaryWalkInRegistrationSchema,
  walkInPatientSearchSchema,
  secretaryPriorityReviewSchema,
  secretaryQueueSessionStatusSchema,
  secretaryQueueStatusSchema,
  secretaryMedicalRequestQuerySchema,
  secretaryMedicalRequestReviewSchema,
  secretaryQueueAutoAssignSchema,
  secretaryProfileSchema,
  unavailablePeriodSchema,
} from "../common/validators/doctorModuleSchemas.js";
import {
  addDoctorUnavailability,
  autoAssignSecretaryQueueNumbers,
  assignSecretaryAppointmentToQueue,
  createSecretaryPriorityRequest,
  cancelDoctorAppointment,
  cancelDoctorAppointmentsByDate,
  createDoctorSchedule,
  createDoctorSchedulesBatch,
  deleteDoctorSchedule,
  getDoctorAppointmentPatient,
  getDoctorModuleProfile,
  getSecretaryPriorityDocument,
  listDoctorAppointments,
  listDoctorPatients,
  listDoctorSchedules,
  listDoctorUnavailability,
  notifySecretaryQueueEntry,
  listSecretaryPriorityRequests,
  recordDoctorAppointmentDiagnosis,
  removeDoctorUnavailability,
  updateSecretaryQueueEntryStatus,
  updateSecretaryQueueSessionStatus,
  updateDoctorModuleProfile,
  updateDoctorSchedule,
  verifySecretaryPriorityRequest,
  registerSecretaryWalkIn,
  searchWalkInPatients,
} from "../services/doctorModuleService.js";
import {
  archivePatient,
  restorePatient,
} from "../services/patientArchiveService.js";
import { auditSensitiveAccess, requestAuditContext, writeAuditTrail } from "../services/auditService.js";
import { getSecretaryQueueDisplay } from "../services/queueDisplayService.js";
import { markDoctorAppointmentNoShow } from "../services/doctorAppointmentNoShowService.js";
import { createServicePriceRuleSchema, updateServicePriceRuleSchema } from "../common/validators/adminSchemas.js";
import { createDoctorPriceRule, listDoctorPriceRules, removeDoctorPriceRule, removeDoctorPriceTemplate, updateDoctorPriceRule } from "../services/doctorPriceRuleService.js";
import {
  createDoctorDiscountRule,
  listDoctorDiscountRules,
  removeDoctorDiscountRule,
  updateDoctorDiscountRule,
} from "../services/doctorDiscountRuleService.js";
import {
  operationIdSchema,
  checkoutExceptionReviewSchema,
  checkoutExceptionQuerySchema,
  paymentQuerySchema,
  secretaryPaymentHistoryQuerySchema,
  recordPaymentSchema,
  verifyPaymentSchema,
} from "../common/validators/operationsSchemas.js";
import {
  listDoctorMedicalRequests,
  listSecretaryMedicalRequests,
  fulfillSecretaryMedicalRequest,
  getSecretaryMedicalRequestDocument,
  releaseDoctorMedicalRequest,
  removeDoctorMedicalRequestDocument,
  reviewSecretaryMedicalRequest,
  saveDoctorMedicalRequestDocument,
} from "../services/medicalRequestService.js";
import {
  generateSecretaryPaymentQr,
  listActiveServicePriceRules,
  listSecretaryPayments,
  listSecretaryUnbilledAppointments,
  listSecretaryPaymentHistory,
  listSecretaryCheckoutExceptions,
  recordSecretaryMedicalRequestPayment,
  recordSecretaryPayment,
  reviewSecretaryCheckoutException,
  syncSecretaryPaymentQr,
  verifySecretaryPayment,
} from "../services/staffOperationsService.js";

export async function getProfile(req, res) {
  const profile = await getDoctorModuleProfile(req.auth.userId);
  res.json({ profile });
}

export async function updateProfile(req, res) {
  const currentProfile = await getDoctorModuleProfile(req.auth.userId);
  const schema =
    currentProfile.role === "DOCTOR"
      ? doctorProfileSchema
      : secretaryProfileSchema;
  const input = schema.parse(req.body);
  const profile = await updateDoctorModuleProfile(req.auth.userId, input);
  res.json({ message: "Profile updated successfully.", profile });
}

export async function getSchedules(req, res) {
  const schedules = await listDoctorSchedules(req.auth.userId);
  res.json({ schedules });
}

export async function createSchedule(req, res) {
  const input = doctorScheduleSchema.parse(req.body);
  const schedule = await createDoctorSchedule(req.auth.userId, input);
  res.status(201).json({ message: "Schedule created successfully.", schedule });
}

export async function createScheduleBatch(req, res) {
  const input = doctorScheduleBatchSchema.parse(req.body);
  const schedules = await createDoctorSchedulesBatch(req.auth.userId, input.schedules, {
    replacementToken: input.replacementToken,
  });
  res.status(201).json({ message: "Clinic hours saved successfully.", schedules });
}

export async function updateSchedule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = doctorScheduleSchema.parse(req.body);
  const schedule = await updateDoctorSchedule(req.auth.userId, id, input);
  res.json({ message: "Schedule updated successfully.", schedule });
}

export async function deleteSchedule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const schedule = await deleteDoctorSchedule(req.auth.userId, id);
  res.json({ message: "Schedule deleted successfully.", schedule });
}

export async function getUnavailability(req, res) {
  const unavailability = await listDoctorUnavailability(req.auth.userId);
  res.json({ unavailability });
}

export async function addUnavailability(req, res) {
  const input = unavailablePeriodSchema.parse(req.body);
  const result = await addDoctorUnavailability(req.auth.userId, input);
  res.status(201).json({
    message:
      result.cancelledAppointments > 0
        ? `Unavailable period saved. ${result.cancelledAppointments} appointment(s) were cancelled and the patients were notified.`
        : "Unavailable period saved.",
    ...result,
  });
}

export async function cancelAppointmentsByDate(req, res) {
  const input = cancelAppointmentsByDateSchema.parse(req.body);
  const result = await cancelDoctorAppointmentsByDate(req.auth.userId, input);
  res.json({
    message:
      result.clinicDateCancelled
        ? `Clinic cancelled for ${input.appointmentDate} and closed to new bookings.`
        : result.cancelledAppointments > 0
          ? `${result.cancelledAppointments} appointment(s) were cancelled and the patients were notified.`
          : "No active appointments matched that date.",
    ...result,
  });
}

export async function removeUnavailability(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  await removeDoctorUnavailability(req.auth.userId, id);
  res.json({ message: "Unavailable period removed." });
}

export async function getAppointments(req, res) {
  const query = doctorAppointmentQuerySchema.parse(req.query);
  const result = await listDoctorAppointments(req.auth.userId, query);
  res.json(result);
}

export async function getAppointmentPatient(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const patient = await getDoctorAppointmentPatient(req.auth.userId, id);
  await auditSensitiveAccess(req, "PATIENT", [patient.id]);
  res.json({ patient });
}

export async function markAppointmentNoShow(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const appointment = await markDoctorAppointmentNoShow(req.auth.userId, id);
  res.json({ message: "Appointment marked as no show.", appointment });
}

export async function getQueueDisplay(req, res) {
  res.set("Cache-Control", "no-store");
  res.json({ display: await getSecretaryQueueDisplay(req.auth.userId) });
}

export async function getPatients(req, res) {
  const query = doctorPatientQuerySchema.parse(req.query);
  const result = await listDoctorPatients(req.auth.userId, query);
  if (query.summary === "true") return res.json(result);
  await auditSensitiveAccess(req, "PATIENT", (query.pageSize ? result.patients : result).map(patient => patient.id));
  res.json(query.pageSize ? result : { patients: result });
}

export async function archivePatientRecord(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { reason } = archivePatientSchema.parse(req.body);
  const archive = await archivePatient(requestAuditContext(req), id, reason, {
    assignedDoctorScope: true,
  });
  res.status(201).json({ message: "Patient archived.", archive });
}

export async function restorePatientRecord(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  await restorePatient(requestAuditContext(req), id, {
    assignedDoctorScope: true,
  });
  res.json({ message: "Patient restored." });
}

export async function saveAppointmentDiagnosis(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = doctorAppointmentDiagnosisSchema.parse(req.body);
  const appointment = await recordDoctorAppointmentDiagnosis(
    req.auth.userId,
    id,
    input,
  );
  let message = "Diagnosis saved to the patient record.";
  if (input.finishConsultation) {
    message = input.diagnosis === undefined
      ? "Consultation completed."
      : "Diagnosis saved and consultation completed.";
  }
  res.json({ message, appointment });
}

export async function getMedicalRequests(req, res) {
  const query = secretaryMedicalRequestQuerySchema.parse(req.query);
  const result =
    req.auth.role === "DOCTOR"
      ? await listDoctorMedicalRequests(req.auth.userId, query)
      : await listSecretaryMedicalRequests(req.auth.userId, query);
  res.json(result);
}

export async function reviewMedicalRequest(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = secretaryMedicalRequestReviewSchema.parse(req.body);
  const request = await reviewSecretaryMedicalRequest(
    req.auth.userId,
    id,
    input,
  );
  res.json({ message: "Medical request updated successfully.", request });
}

export async function uploadMedicalRequestDocument(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const request = await saveDoctorMedicalRequestDocument(
    req.auth.userId,
    id,
    req.file,
    req.body,
  );
  res.status(201).json({
    message: "Medical request document uploaded successfully.",
    request,
  });
}

export async function deleteMedicalRequestDocument(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const request = await removeDoctorMedicalRequestDocument(
    req.auth.userId,
    id,
  );
  res.json({
    message: "Medical request document removed successfully.",
    request,
  });
}

export async function releaseMedicalRequest(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const request = await releaseDoctorMedicalRequest(req.auth.userId, id);
  res.json({ message: "Medical request released to the patient.", request });
}

export async function fulfillMedicalRequest(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const request = await fulfillSecretaryMedicalRequest(req.auth.userId, id, req.body);
  res.json({ message: request.deliveryMethod === "ONLINE" ? "Document sent to the patient." : "Medical request completed.", request });
}

export async function downloadMedicalRequestDocument(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const document = await getSecretaryMedicalRequestDocument(req.auth.userId, id);
  await writeAuditTrail({ ...requestAuditContext(req), action: "MEDICAL_REQUEST_DOWNLOAD_STARTED", entityType: "MEDICAL_REQUEST", entityId: id });
  res.set("Cache-Control", "private, no-store");
  res.type(document.mimeType);
  res.attachment(document.fileName);
  res.send(document.body);
}

export async function getPayments(req, res) {
  const query = paymentQuerySchema.parse(req.query);
  const [payments, unbilledAppointments] = await Promise.all([
    listSecretaryPayments(req.auth.userId, query),
    listSecretaryUnbilledAppointments(req.auth.userId, query),
  ]);
  res.json({ payments, unbilledAppointments });
}

export async function getPaymentHistory(req, res) {
  const query = secretaryPaymentHistoryQuerySchema.parse(req.query);
  res.json(await listSecretaryPaymentHistory(req.auth.userId, query));
}

export async function getCheckoutExceptions(req, res) {
  const query = checkoutExceptionQuerySchema.parse(req.query);
  const page = await listSecretaryCheckoutExceptions(req.auth.userId, query);
  res.json(page);
}

export async function reviewCheckoutException(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const { note, checkoutSessionId } = checkoutExceptionReviewSchema.parse(req.body);
  const result = await reviewSecretaryCheckoutException(
    req.auth.userId, id, note, checkoutSessionId,
  );
  res.json({ message: "Checkout exception marked reviewed.", ...result });
}

export async function getActivePriceRules(req, res) {
  const priceRules = await listActiveServicePriceRules({ secretaryUserId: req.auth.userId });
  res.json({ priceRules });
}

export async function getDiscountRules(req, res) {
  const discountRules = await listDoctorDiscountRules(req.auth.userId);
  res.json({ discountRules });
}

export async function createManagedDiscountRule(req, res) {
  const input = doctorDiscountRuleSchema.parse(req.body);
  const discountRule = await createDoctorDiscountRule(requestAuditContext(req), input);
  res.status(201).json({ discountRule });
}

export async function updateManagedDiscountRule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = doctorDiscountRuleSchema.parse(req.body);
  const discountRule = await updateDoctorDiscountRule(requestAuditContext(req), id, input);
  res.json({ discountRule });
}

export async function removeManagedDiscountRule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  await removeDoctorDiscountRule(requestAuditContext(req), id);
  res.json({ message: "Discount rule removed." });
}

export async function getManagedPriceRules(req, res) {
  res.json(await listDoctorPriceRules(req.auth.userId));
}

export async function createManagedPriceRule(req, res) {
  const input = createServicePriceRuleSchema.parse(req.body);
  const priceRule = await createDoctorPriceRule(requestAuditContext(req), input);
  res.status(201).json({ priceRule });
}

export async function updateManagedPriceRule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = updateServicePriceRuleSchema.parse(req.body);
  const priceRule = await updateDoctorPriceRule(requestAuditContext(req), id, input);
  res.json({ priceRule });
}

export async function removeManagedPriceRule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  await removeDoctorPriceRule(requestAuditContext(req), id);
  res.json({ message: "Price rule removed." });
}

export async function removeManagedPriceTemplate(req, res) {
  const code = createServicePriceRuleSchema.shape.code.parse(req.params.code);
  await removeDoctorPriceTemplate(requestAuditContext(req), code);
  res.json({ message: "Price setup item removed." });
}

export async function savePayment(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = recordPaymentSchema.parse(req.body);
  const payment = await recordSecretaryPayment(req.auth.userId, id, input);
  res.status(201).json({ message: input.amountPaid > 0 ? "Payment recorded and verified." : "Charges saved.", payment });
}

export async function saveMedicalRequestPayment(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = recordPaymentSchema.parse(req.body);
  const payment = await recordSecretaryMedicalRequestPayment(
    req.auth.userId,
    id,
    input,
  );
  res.status(201).json({ message: input.amountPaid > 0 ? "Payment recorded and verified." : "Charges saved.", payment });
}

export async function reviewPayment(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const input = verifyPaymentSchema.parse(req.body);
  const payment = await verifySecretaryPayment(req.auth.userId, id, input);
  res.json({ message: "Payment verification completed.", payment });
}

export async function generatePaymentQr(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const result = await generateSecretaryPaymentQr(req.auth.userId, id);
  res.json({
    message: result.qr.reused
      ? "Active payment QR reopened."
      : "Payment QR generated.",
    ...result,
  });
}

export async function getPaymentQrStatus(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const result = await syncSecretaryPaymentQr(req.auth.userId, id);
  res.json(result);
}

export async function callQueue(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { status, confirmAbsence, reason } = secretaryQueueStatusSchema.parse(req.body);
  const queue = await updateSecretaryQueueEntryStatus(
    req.auth.userId,
    id,
    status,
    { confirmAbsence, reason },
  );
  res.json({
    message: `Queue number ${queue.queueNumber} marked ${status.toLowerCase()}.`,
    queue,
  });
}

export async function updateQueueSession(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { status } = secretaryQueueSessionStatusSchema.parse(req.body);
  const session = await updateSecretaryQueueSessionStatus(
    req.auth.userId,
    id,
    status,
  );
  res.json({ message: "Queue session updated.", session });
}

export async function autoAssignQueues(req, res) {
  const input = secretaryQueueAutoAssignSchema.parse(req.body);
  const result = await autoAssignSecretaryQueueNumbers(req.auth.userId, input);
  res.status(201).json({
    message:
      result.assignedAppointments.length > 0
        ? `${result.assignedAppointments.length} queue number(s) assigned.`
        : "No ready appointments need queue numbers.",
    ...result,
  });
}

export async function addPriorityRequest(req, res) {
  const input = secretaryPriorityRequestSchema.parse(req.body);
  const request = await createSecretaryPriorityRequest(
    req.auth.userId,
    input,
  );
  res.status(201).json({
    message: "Priority request created for secretary verification.",
    request,
  });
}

export async function getPriorityRequests(req, res) {
  const query = secretaryPriorityQuerySchema.parse(req.query);
  const requests = await listSecretaryPriorityRequests(
    req.auth.userId,
    query,
  );
  res.json({ requests });
}

export async function downloadPriorityDocument(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const document = await getSecretaryPriorityDocument(req.auth.userId, id);
  await writeAuditTrail({ ...requestAuditContext(req), action: "PRIORITY_DOCUMENT_DOWNLOAD_STARTED", entityType: "PRIORITY_REQUEST", entityId: id });
  res.set("Cache-Control", "private, no-store");
  res.type(document.mimeType);
  res.attachment(document.fileName);
  res.send(document.body);
}

export async function verifyPriority(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = secretaryPriorityReviewSchema.parse(req.body);
  const request = await verifySecretaryPriorityRequest(
    req.auth.userId,
    id,
    input,
  );
  res.json({ message: "Priority request reviewed.", request });
}

export async function notifyQueue(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { noticeType } = secretaryQueueNotificationSchema.parse(req.body);
  const queue = await notifySecretaryQueueEntry(
    req.auth.userId,
    id,
    noticeType,
  );
  const label = `queue #${queue.queueNumber}`;
  const message = queue.smsStatus === "FAILED"
    ? `SMS could not be sent for ${label}. Check the patient's contact number and SMS delivery status.`
    : queue.smsStatus === "SENT"
      ? `The SMS for ${label} has already been accepted by the SMS provider.`
      : queue.smsStatus === "PROCESSING"
        ? `The SMS for ${label} is being sent.`
        : `SMS ${queue.smsAlreadyRequested ? "already " : ""}queued for ${label}.`;
  res.status(queue.smsStatus === "FAILED" ? 422 : 200).json({
    message,
    queue,
  });
}

export async function assignAppointmentQueue(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const appointment = await assignSecretaryAppointmentToQueue(
    req.auth.userId,
    id,
  );
  res.status(201).json({
    message: appointment.bookingPath === "APPOINTMENT"
      ? "Patient registered for the appointment and notified."
      : `Queue #${appointment.queue.queueNumber} was assigned and the patient was notified.`,
    appointment,
  });
}

export async function callAppointmentPatient(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const appointment = await assignSecretaryAppointmentToQueue(req.auth.userId, id, { callPatient: true });
  res.json({ message: "Patient called.", appointment });
}

export async function cancelAppointment(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const { reason } = doctorCancellationSchema.parse(req.body);
  const appointment = await cancelDoctorAppointment(
    req.auth.userId,
    id,
    reason,
  );
  res.json({
    message: "Appointment cancelled and the patient was notified.",
    appointment,
  });
}

export function reviewAppointment(_req, res) {
  res.status(410).json({
    message: "Appointments are confirmed when booked. Use cancellation if the visit cannot proceed.",
    details: { code: "APPOINTMENT_REVIEW_RETIRED" },
  });
}

export async function createSecretaryWalkIn(req, res) {
  const input = secretaryWalkInRegistrationSchema.parse(req.body);
  const result = await registerSecretaryWalkIn(req.auth.userId, input);
  res.status(201).json({
    message: result.bookingPath === "APPOINTMENT"
      ? "Appointment confirmed successfully."
      : "Walk-in registered with queue number " + result.queueNumber + ".",
    ...result,
  });
}

export async function findWalkInPatients(req, res) {
  const query = walkInPatientSearchSchema.parse(req.query);
  const patients = await searchWalkInPatients(req.auth.userId, query);
  res.json({ patients });
}

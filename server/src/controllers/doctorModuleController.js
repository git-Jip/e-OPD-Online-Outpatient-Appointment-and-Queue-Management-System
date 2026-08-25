import {
  cancelAppointmentsByDateSchema,
  doctorAppointmentQuerySchema,
  doctorCancellationSchema,
  doctorModuleIdSchema,
  doctorPatientQuerySchema,
  doctorProfileSchema,
  doctorScheduleSchema,
  secretaryMedicalRequestQuerySchema,
  secretaryMedicalRequestReviewSchema,
  secretaryProfileSchema,
  unavailablePeriodSchema,
} from "../common/validators/doctorModuleSchemas.js";
import {
  addDoctorUnavailability,
  cancelDoctorAppointment,
  cancelDoctorAppointmentsByDate,
  createDoctorSchedule,
  deactivateDoctorSchedule,
  getDoctorModuleProfile,
  listDoctorAppointments,
  listDoctorPatients,
  listDoctorSchedules,
  listDoctorUnavailability,
  removeDoctorUnavailability,
  updateDoctorModuleProfile,
  updateDoctorSchedule,
} from "../services/doctorModuleService.js";
import {
  operationIdSchema,
  paymentQuerySchema,
  recordPaymentSchema,
  verifyPaymentSchema,
} from "../common/validators/operationsSchemas.js";
import {
  listSecretaryMedicalRequests,
  removeSecretaryMedicalRequestDocument,
  reviewSecretaryMedicalRequest,
  saveSecretaryMedicalRequestDocument,
} from "../services/medicalRequestService.js";
import {
  listActiveServicePriceRules,
  listSecretaryPayments,
  recordSecretaryPayment,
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

export async function updateSchedule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = doctorScheduleSchema.parse(req.body);
  const schedule = await updateDoctorSchedule(req.auth.userId, id, input);
  res.json({ message: "Schedule updated successfully.", schedule });
}

export async function deactivateSchedule(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const schedule = await deactivateDoctorSchedule(req.auth.userId, id);
  res.json({ message: "Schedule deactivated successfully.", schedule });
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
      result.cancelledAppointments > 0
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

export async function getPatients(req, res) {
  const query = doctorPatientQuerySchema.parse(req.query);
  const patients = await listDoctorPatients(req.auth.userId, query);
  res.json({ patients });
}

export async function getMedicalRequests(req, res) {
  const query = secretaryMedicalRequestQuerySchema.parse(req.query);
  const result = await listSecretaryMedicalRequests(req.auth.userId, query);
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
  const request = await saveSecretaryMedicalRequestDocument(
    req.auth.userId,
    id,
    req.file,
  );
  res.status(201).json({
    message: "Medical request document uploaded successfully.",
    request,
  });
}

export async function deleteMedicalRequestDocument(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const request = await removeSecretaryMedicalRequestDocument(
    req.auth.userId,
    id,
  );
  res.json({
    message: "Medical request document removed successfully.",
    request,
  });
}

export async function getPayments(req, res) {
  const query = paymentQuerySchema.parse(req.query);
  const payments = await listSecretaryPayments(req.auth.userId, query);
  res.json({ payments });
}

export async function getActivePriceRules(_req, res) {
  const priceRules = await listActiveServicePriceRules();
  res.json({ priceRules });
}

export async function savePayment(req, res) {
  const { id } = doctorModuleIdSchema.parse(req.params);
  const input = recordPaymentSchema.parse(req.body);
  const payment = await recordSecretaryPayment(req.auth.userId, id, input);
  res.status(201).json({ message: "Payment record saved.", payment });
}

export async function reviewPayment(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const input = verifyPaymentSchema.parse(req.body);
  const payment = await verifySecretaryPayment(req.auth.userId, id, input);
  res.json({ message: "Payment verification completed.", payment });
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

import {
  doctorAppointmentQuerySchema,
  doctorCancellationSchema,
  doctorModuleIdSchema,
  doctorPatientQuerySchema,
  doctorProfileSchema,
  doctorScheduleSchema,
  secretaryProfileSchema,
  unavailablePeriodSchema,
} from "../common/validators/doctorModuleSchemas.js";
import {
  addDoctorUnavailability,
  cancelDoctorAppointment,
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

import {
  createPriorityRequestSchema,
  patientSearchSchema,
  priorityQuerySchema,
  processAppointmentSchema,
  queueQuerySchema,
  queueSessionStatusSchema,
  queueStatusSchema,
  staffAppointmentQuerySchema,
  staffIdSchema,
  staffProfileSchema,
  verifyPrioritySchema,
  walkInRegistrationSchema,
} from "../common/validators/staffSchemas.js";
import {
  assignAppointmentToQueue,
  createPriorityRequest,
  listPriorityRequests,
  listQueueSessions,
  listStaffAppointments,
  listStaffDoctors,
  getStaffProfileForUser,
  processStaffAppointment,
  registerWalkIn,
  searchPatients,
  updateQueueEntryStatus,
  updateQueueSessionStatus,
  updateStaffProfile,
  verifyPriorityRequest,
} from "../services/staffService.js";

export async function getProfile(req, res) {
  const profile = await getStaffProfileForUser(req.auth.userId);
  res.json({ profile });
}

export async function updateProfile(req, res) {
  const input = staffProfileSchema.parse(req.body);
  const profile = await updateStaffProfile(req.auth.userId, input);
  res.json({ message: "Profile updated successfully.", profile });
}

export async function getDoctors(_req, res) {
  const doctors = await listStaffDoctors();
  res.json({ doctors });
}

export async function findPatients(req, res) {
  const { search } = patientSearchSchema.parse(req.query);
  const patients = await searchPatients(search);
  res.json({ patients });
}

export async function createWalkIn(req, res) {
  const input = walkInRegistrationSchema.parse(req.body);
  const result = await registerWalkIn(req.auth.userId, input);
  res.status(201).json({
    message: `Walk-in registered with queue number ${result.queueNumber}.`,
    ...result,
  });
}

export async function getAppointments(req, res) {
  const query = staffAppointmentQuerySchema.parse(req.query);
  const appointments = await listStaffAppointments(query);
  res.json({ appointments });
}

export async function processAppointment(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const input = processAppointmentSchema.parse(req.body);
  const appointment = await processStaffAppointment(
    req.auth.userId,
    id,
    input,
  );
  res.json({ message: "Appointment processed successfully.", appointment });
}

export async function assignQueue(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const queue = await assignAppointmentToQueue(req.auth.userId, id);
  res.status(201).json({
    message: `Queue number ${queue.queueNumber} assigned.`,
    queue,
  });
}

export async function getQueues(req, res) {
  const query = queueQuerySchema.parse(req.query);
  const sessions = await listQueueSessions(query);
  res.json({ sessions });
}

export async function updateQueue(req, res) {
  const { id } = staffIdSchema.parse(req.params);
  const { status } = queueStatusSchema.parse(req.body);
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

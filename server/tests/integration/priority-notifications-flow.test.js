import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { createSecretaryPriorityRequest } from "../../src/services/doctorModuleService.js";
import { createPriorityRequest } from "../../src/services/staffService.js";
import { assignQueueEntry } from "../../src/services/queueService.js";
import { bookPatientAppointment } from "../../src/services/appointmentService.js";
import {
  listUserNotifications, markNotificationRead, dismissReadNotifications,
} from "../../src/services/notificationService.js";
import { checkStaffNotifications } from "../../src/services/staffNotificationService.js";

const database = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.match(database.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const today = "2098-04-14";
const tomorrow = "2098-04-15";
const stamp = randomUUID().slice(0, 8);
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T04:00:00Z`) });

async function createUser(role, name, profile) {
  return prisma.user.create({
    data: { roleId: role.id, email: `priority-alert-${name}-${stamp}@example.invalid`,
      termsAcceptedAt: new Date(), termsVersion: "test", ...profile },
    include: { doctor: true, patient: true },
  });
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role]));
  const doctor = await createUser(roles.DOCTOR, "doctor", { doctor: { create: {
    firstName: "Priority", lastName: "Doctor", contactNumber: "09990000001",
    licenseNumber: stamp, specialization: "General Medicine", isAcceptingAppointments: true,
  } } });
  const otherDoctor = await createUser(roles.DOCTOR, "other-doctor", { doctor: { create: {
    firstName: "Other", lastName: "Doctor", contactNumber: "09990000002",
    licenseNumber: `other-${stamp}`, specialization: "General Medicine",
  } } });
  const secretaryProfile = (doctorId, employeeNumber) => ({ doctorSecretary: { create: {
    assignedDoctorId: doctorId, firstName: "Priority", lastName: "Secretary",
    employeeNumber, contactNumber: employeeNumber === stamp ? "09990000003" : "09990000006",
  } } });
  const secretary = await createUser(roles.DOCTOR_SECRETARY, "secretary", secretaryProfile(doctor.doctor.id, stamp));
  const outsider = await createUser(roles.DOCTOR_SECRETARY, "outsider", secretaryProfile(otherDoctor.doctor.id, `other-${stamp}`));
  const staff = await createUser(roles.OPD_STAFF, "staff", { opdStaff: { create: {
    firstName: "Priority", lastName: "Staff", employeeNumber: stamp, contactNumber: "09990000004", position: "OPD Clerk",
  } } });
  const patientProfile = { firstName: "Fictional", lastName: "Patient", dateOfBirth: new Date("1950-01-01"),
    contactNumber: "09990000005", addressLine: "Test address" };
  const patient = await createUser(roles.PATIENT, "patient", { patient: { create: patientProfile } });
  const session = await prisma.queueSession.create({ data: {
    doctorId: doctor.doctor.id, queueDate: new Date(today), openedById: secretary.id, lastIssuedNumber: 10,
  } });
  let number = 0;
  const queue = (status = "WAITING") => prisma.queue.create({ data: {
    queueSessionId: session.id, patientId: patient.patient.id, createdById: staff.id, queueNumber: ++number, status,
  } });
  const alerts = (request) => prisma.notification.findMany({ where: {
    deduplicationKey: `staff:priority-request:${request.id}:${secretary.id}`,
  } });

  const secretaryQueue = await queue();
  const secretaryClaim = await createSecretaryPriorityRequest(secretary.id, {
    queueEntryId: secretaryQueue.id, category: "PERSON_WITH_DISABILITY",
  });
  const [immediate] = await alerts(secretaryClaim);
  assert.equal(immediate.title, "New priority request");
  assert.equal(immediate.queueEntryId, secretaryQueue.id);
  assert.match(immediate.message, /Fictional Patient.*person with disability/);

  const staffQueue = await queue();
  const staffClaim = await createPriorityRequest(staff.id, { queueEntryId: staffQueue.id, category: "PREGNANT" });
  assert.equal((await alerts(staffClaim)).length, 1, "OPD-created claims notify immediately.");

  const appointment = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, bookedById: patient.id,
    appointmentDate: new Date(today), startTime: "12:00", endTime: "13:00",
    source: "ONLINE", bookingPath: "SCHEDULE", status: "CHECKED_IN",
  } });
  await prisma.$transaction((transaction) =>
    assignQueueEntry(transaction, patient.id, appointment, "SENIOR_CITIZEN"));
  const queuedClaim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: appointment.id } });
  assert.equal((await alerts(queuedClaim)).length, 1, "Queue assignment creates the secretary notice atomically.");

  const missedQueue = await queue();
  const missedClaim = await prisma.priorityRequest.create({ data: {
    patientId: patient.patient.id, queueEntryId: missedQueue.id, category: "PERSON_WITH_DISABILITY",
    requestedAt: new Date(`${today}T02:00:00Z`),
  } });
  await Promise.all([listUserNotifications(secretary.id, false), listUserNotifications(secretary.id, true)]);
  const [recovered] = await alerts(missedClaim);
  assert.equal((await alerts(missedClaim)).length, 1, "Concurrent inbox reads recover old pending claims once.");
  assert.equal(recovered.queueEntryId, missedQueue.id);
  await markNotificationRead(secretary.id, recovered.id);
  await dismissReadNotifications(secretary.id);
  await checkStaffNotifications(prisma);
  const inbox = await listUserNotifications(secretary.id, false);
  assert.equal(inbox.notifications.some((notification) => notification.id === recovered.id), false);
  assert.equal((await alerts(missedClaim)).length, 1, "A cleared priority notice is retained for deduplication.");

  const servedQueue = await queue("SERVING");
  const endedClaim = await prisma.priorityRequest.create({ data: {
    patientId: patient.patient.id, queueEntryId: servedQueue.id, category: "PREGNANT",
  } });
  const approvedQueue = await queue();
  const approvedClaim = await prisma.priorityRequest.create({ data: {
    patientId: patient.patient.id, queueEntryId: approvedQueue.id, category: "SENIOR_CITIZEN", status: "APPROVED",
  } });
  await checkStaffNotifications(prisma);
  assert.equal((await alerts(endedClaim)).length, 0);
  assert.equal((await alerts(approvedClaim)).length, 0);

  const bookingPatient = await createUser(roles.PATIENT, "booking-patient", { patient: { create: {
    ...patientProfile, firstName: "Booking",
  } } });
  await prisma.doctorSchedule.create({ data: {
    doctorId: doctor.doctor.id,
    dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(tomorrow).getUTCDay()],
    startTime: "09:00", endTime: "12:00",
    bookingMethod: "APPOINTMENT", effectiveFrom: new Date(tomorrow), effectiveUntil: new Date(tomorrow),
    createdById: doctor.id,
  } });
  const booked = await bookPatientAppointment(bookingPatient.id, {
    doctorId: doctor.doctor.id, appointmentDate: tomorrow, bookingPath: "APPOINTMENT",
    startTime: "09:00", priorityCategory: "PERSON_WITH_DISABILITY", reasonForVisit: "Test booking",
  });
  const bookedClaim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: booked.id } });
  assert.equal((await alerts(bookedClaim)).length, 1, "Future booked priority requests notify when submitted.");

  const notifiedIds = [secretaryClaim.id, staffClaim.id, queuedClaim.id, missedClaim.id, bookedClaim.id];
  for (const claimId of notifiedIds) {
    assert.equal(await prisma.notification.count({ where: {
      deduplicationKey: { startsWith: `staff:priority-request:${claimId}:` },
    } }), 1, "Only the assigned active secretary receives each priority request.");
  }
  assert.equal((await listUserNotifications(outsider.id, false)).unreadCount, 0);
  assert.equal((await listUserNotifications(doctor.id, false)).notifications.some((item) => item.title === "New priority request"), false);
  console.log("Priority notifications cover immediate submission, queue assignment, old pending recovery, doctor scope, deduplication and cleared state.");
} finally {
  await prisma.$disconnect();
  mock.timers.reset();
}

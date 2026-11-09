import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { updateSecretaryQueueEntryStatus } from "../../src/services/doctorModuleService.js";
import { callQueue, getPayments } from "../../src/controllers/doctorModuleController.js";

assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const tag = randomUUID().slice(0, 8);
const today = new Date(`${getBusinessDateText()}T00:00:00Z`);
const yesterday = new Date(today.getTime() - 86400000);
const tomorrow = new Date(today.getTime() + 86400000);
let number = 0;
let checks = 0;

async function user(roleCode, label, profile = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `finish-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { doctor: true, patient: true } });
}

try {
  await ensureSystemRoles();
  const doctorProfile = label => ({ doctor: { create: { firstName: label, lastName: "Doctor",
    contactNumber: `D-${tag}-${label}`, licenseNumber: `D-${tag}-${label}`, specialization: "General Medicine" } } });
  const doctor = await user("DOCTOR", "doctor", doctorProfile("Assigned"));
  const foreignDoctor = await user("DOCTOR", "foreign-doctor", doctorProfile("Foreign"));
  const secretaryProfile = (label, doctorId) => ({ doctorSecretary: { create: { firstName: label, lastName: "Secretary",
    contactNumber: `S-${tag}-${label}`, employeeNumber: `S-${tag}-${label}`, assignedDoctorId: doctorId } } });
  const secretary = await user("DOCTOR_SECRETARY", "secretary", secretaryProfile("Assigned", doctor.doctor.id));
  const foreignSecretary = await user("DOCTOR_SECRETARY", "foreign-secretary", secretaryProfile("Foreign", foreignDoctor.doctor.id));
  const staff = await user("OPD_STAFF", "staff");
  const patient = await user("PATIENT", "patient", { patient: { create: { firstName: "Finish", lastName: "Patient",
    contactNumber: `P-${tag}`, addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } } });
  const session = await prisma.queueSession.create({ data: { doctorId: doctor.doctor.id, queueDate: today, openedById: secretary.id } });
  const pastSession = await prisma.queueSession.create({ data: { doctorId: doctor.doctor.id, queueDate: yesterday, openedById: secretary.id } });
  const futureSession = await prisma.queueSession.create({ data: { doctorId: doctor.doctor.id, queueDate: tomorrow, openedById: secretary.id } });
  const prices = {};
  for (const [bookingPath, code, amount] of [["SCHEDULE", "OPD_SCHEDULE_CONSULTATION", 300], ["APPOINTMENT", "OPD_CONSULTATION", 400]]) {
    prices[bookingPath] = await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code,
      name: `${bookingPath} consultation`, amount, createdById: doctor.id, updatedById: doctor.id } });
  }
  const startedAt = new Date(Date.now() - 60000);
  async function visit({ bookingPath = "SCHEDULE", diagnosis = "Doctor's existing diagnosis", status = "IN_CONSULTATION",
    queueStatus = "SERVING", queueSession = session, appointmentDate = today } = {}) {
    number++;
    return prisma.appointment.create({ data: { patientId: patient.patient.id, doctorId: doctor.doctor.id,
      bookedById: patient.id, appointmentDate, startTime: `${String(8 + Math.floor(number / 60)).padStart(2, "0")}:${String(number % 60).padStart(2, "0")}`,
      endTime: "23:59", source: "WALK_IN", bookingPath, status, diagnosis,
      queue: { create: { queueSessionId: queueSession.id, patientId: patient.patient.id, createdById: secretary.id,
        queueNumber: number, status: queueStatus, calledAt: startedAt, serviceStartedAt: startedAt } } }, include: { queue: true } });
  }
  async function payments() {
    let result;
    await getPayments({ auth: { userId: secretary.id }, query: {} }, { json: body => { result = body; } });
    return result;
  }
  async function snapshot(appointment) {
    return {
      appointment: await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } }),
      queue: await prisma.queue.findUniqueOrThrow({ where: { id: appointment.queue.id } }),
      session: await prisma.queueSession.findUniqueOrThrow({ where: { id: appointment.queue.queueSessionId } }),
      bills: await prisma.paymentRecord.findMany({ where: { appointmentId: appointment.id } }),
      audits: await prisma.auditTrail.count({ where: { entityId: appointment.queue.id } }),
      notifications: await prisma.notification.count({ where: { appointmentId: appointment.id } }),
    };
  }
  async function rejectUnchanged(appointment, actor = secretary.id, expectedCode = 409) {
    const before = await snapshot(appointment);
    await assert.rejects(updateSecretaryQueueEntryStatus(actor, appointment.queue.id, "COMPLETED"), error => error.statusCode === expectedCode);
    assert.deepEqual(await snapshot(appointment), before);
    checks++;
  }

  // The HTTP controller accepts only status; a Secretary cannot overwrite the doctor's diagnosis.
  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    for (const diagnosis of ["Doctor's existing diagnosis", null]) {
      const appointment = await visit({ bookingPath, diagnosis });
      await prisma.queueSession.update({ where: { id: session.id }, data: { currentlyServingNumber: appointment.queue.queueNumber } });
      let result;
      await callQueue({ auth: { userId: secretary.id }, params: { id: appointment.queue.id },
        body: { status: "COMPLETED", diagnosis: "Unauthorized replacement" } }, { json: body => { result = body; } });
      assert.equal(result.queue.status, "COMPLETED");
      const after = await snapshot(appointment);
      assert.equal(after.appointment.status, "COMPLETED");
      const hospitalHistory = await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } });
      assert.equal(hospitalHistory.isExistingHospitalPatient, true);
      assert.equal(hospitalHistory.lastHospitalVisitDate.toISOString().slice(0, 10), today.toISOString().slice(0, 10));
      assert.equal(hospitalHistory.previousHospitalDoctor, "Assigned Doctor");
      assert.equal(after.queue.status, "COMPLETED");
      assert.equal(after.appointment.diagnosis, diagnosis);
      assert.ok(after.appointment.completedAt instanceof Date);
      assert.equal(after.appointment.completedAt.getTime(), after.queue.completedAt.getTime());
      assert.equal(after.queue.calledAt.getTime(), startedAt.getTime());
      assert.equal(after.queue.serviceStartedAt.getTime(), startedAt.getTime());
      assert.equal(after.session.currentlyServingNumber, null);
      assert.equal(after.bills.length, 1);
      assert.equal(Number(after.bills[0].amountDue), bookingPath === "SCHEDULE" ? 300 : 400);
      assert.equal(after.bills[0].status, "UNPAID");
      assert.equal(after.bills[0].isPosted, false);
      assert.equal(after.audits, 1);
      assert.equal(await prisma.notification.count({ where: { appointmentId: appointment.id, type: "QUEUE_UPDATE" } }), 1);
      assert.ok((await payments()).payments.some(bill => bill.appointment?.id === appointment.id));
      checks++;
      await rejectUnchanged(appointment);
    }
  }

  // Pausing new calls does not prevent finishing a consultation already in progress.
  const paused = await visit();
  await prisma.queueSession.update({ where: { id: session.id }, data: { status: "PAUSED", currentlyServingNumber: paused.queue.queueNumber } });
  await updateSecretaryQueueEntryStatus(secretary.id, paused.queue.id, "COMPLETED");
  assert.equal((await snapshot(paused)).session.status, "PAUSED");
  assert.equal((await snapshot(paused)).session.currentlyServingNumber, null);
  checks++;
  await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN" } });

  // Finishing never rewrites a saved bill, including its posted or received amounts.
  const existing = await visit({ bookingPath: "APPOINTMENT" });
  const bill = await prisma.paymentRecord.create({ data: { appointmentId: existing.id, subtotal: 550, totalDiscount: 50,
    amountDue: 500, amountPaid: 500, method: "CASH", status: "VERIFIED", isPosted: true } });
  await updateSecretaryQueueEntryStatus(secretary.id, existing.queue.id, "COMPLETED");
  assert.deepEqual((await snapshot(existing)).bills, [bill]);
  checks++;

  // An unset rate must still expose the completed consultation as charges to prepare.
  await prisma.doctorServicePriceRule.update({ where: { id: prices.SCHEDULE.id }, data: { isActive: false } });
  const unpriced = await visit({ diagnosis: null });
  await updateSecretaryQueueEntryStatus(secretary.id, unpriced.queue.id, "COMPLETED");
  assert.equal((await snapshot(unpriced)).bills.length, 0);
  assert.ok((await payments()).unbilledAppointments.some(appointment => appointment.id === unpriced.id));
  checks++;
  await prisma.doctorServicePriceRule.update({ where: { id: prices.SCHEDULE.id }, data: { isActive: true } });

  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    for (const queueStatus of ["WAITING", "CALLED", "SKIPPED", "CANCELLED"]) {
      await rejectUnchanged(await visit({ bookingPath, queueStatus }));
    }
    await rejectUnchanged(await visit({ bookingPath, status: "IN_QUEUE" }));
    await rejectUnchanged(await visit({ bookingPath, queueSession: pastSession, appointmentDate: yesterday }));
    await rejectUnchanged(await visit({ bookingPath, appointmentDate: yesterday }));
    await rejectUnchanged(await visit({ bookingPath, queueSession: futureSession, appointmentDate: tomorrow }));
    const closed = await visit({ bookingPath });
    await prisma.queueSession.update({ where: { id: session.id }, data: { status: "CLOSED" } });
    await rejectUnchanged(closed);
    await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN" } });
  }
  const protectedVisit = await visit();
  for (const actor of [doctor.id, staff.id, patient.id]) await rejectUnchanged(protectedVisit, actor, 403);
  await rejectUnchanged(protectedVisit, foreignSecretary.id, 404);

  // Two finish requests must commit one completion, bill, audit, and patient notice.
  const concurrent = await visit();
  const outcomes = await Promise.allSettled([0, 1].map(() => updateSecretaryQueueEntryStatus(secretary.id, concurrent.queue.id, "COMPLETED")));
  assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(outcomes.find(result => result.status === "rejected").reason.statusCode, 409);
  const completed = await snapshot(concurrent);
  assert.equal(completed.bills.length, 1);
  assert.equal(completed.audits, 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: concurrent.id, type: "QUEUE_UPDATE" } }), 1);
  checks++;
  console.log(`Secretary Finish integration passed (${checks} scenarios).`);
} finally {
  await prisma.$disconnect();
}

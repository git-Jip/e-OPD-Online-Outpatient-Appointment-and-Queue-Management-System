import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { bookPatientAppointment } from "../../src/services/appointmentService.js";
import { registerSecretaryWalkIn } from "../../src/services/doctorModuleService.js";
import { registerWalkIn } from "../../src/services/staffService.js";

assert.equal(env.NODE_ENV, "test");
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false, "Fictional visits must not send SMS.");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/,
  "Run this test only through the disposable integration-test runner.");

const tag = crypto.randomUUID().slice(0, 8);
const today = getBusinessDateText();
const asDate = (value) => new Date(`${value}T00:00:00.000Z`);
const nextDate = asDate(today);
nextDate.setUTCDate(nextDate.getUTCDate() + 1);
const tomorrow = nextDate.toISOString().slice(0, 10);
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T12:00:00+08:00`) });
const weekdays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const userIds = [];
const doctorIds = [];
const patientIds = [];
const doctors = [];
const secretaries = [];
let staff;
let checks = 0;

async function check(name, action) {
  await action();
  checks += 1;
  console.log(`PASS ${name}`);
}

async function createUser(roleId, name, profile) {
  const user = await prisma.user.create({
    data: {
      roleId, email: `walk-in-limit-${tag}-${name}@eopd.test`,
      termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
    },
    include: { patient: true, doctor: true },
  });
  userIds.push(user.id);
  if (user.patient) patientIds.push(user.patient.id);
  return user;
}

const clinic = (doctorIndex = 0) => ({
  doctorId: doctors[doctorIndex].doctor.id, appointmentDate: today,
  bookingPath: "SCHEDULE", reasonForVisit: "Fictional walk-in daily-limit check",
});
const appointment = (doctorIndex = 0, startTime = "14:00", date = today) => {
  const [hours, minutes] = startTime.split(":").map(Number);
  const endMinutes = hours * 60 + minutes + 30;
  return {
    doctorId: doctors[doctorIndex].doctor.id, appointmentDate: date,
    bookingPath: "APPOINTMENT", startTime,
    endTime: `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`,
    reasonForVisit: "Fictional appointment daily-limit check",
  };
};
const secretaryVisit = (patient, doctorIndex = 0, input = clinic(doctorIndex)) =>
  registerSecretaryWalkIn(secretaries[doctorIndex].id, {
    ...input, existingPatientId: patient.patient.id,
  });
const staffVisit = (patient, input) => registerWalkIn(staff.id, {
  ...input, existingPatientId: patient.patient.id,
}, "http://localhost:5173");

async function snapshot() {
  const [appointments, queues, notifications, priorityRequests, audits, sessions] = await Promise.all([
    prisma.appointment.count({ where: { doctorId: { in: doctorIds } } }),
    prisma.queue.count({ where: { queueSession: { doctorId: { in: doctorIds } } } }),
    prisma.notification.count({ where: { userId: { in: userIds } } }),
    prisma.priorityRequest.count({ where: { patientId: { in: patientIds } } }),
    prisma.auditTrail.count({ where: { actorUserId: { in: userIds } } }),
    prisma.queueSession.findMany({
      where: { doctorId: { in: doctorIds } },
      select: { doctorId: true, lastIssuedNumber: true, scheduleQueueOrder: true },
      orderBy: { doctorId: "asc" },
    }),
  ]);
  return { appointments, queues, notifications, priorityRequests, audits, sessions };
}

async function expectDailyLimit(action, date = today) {
  const before = await snapshot();
  await assert.rejects(action, (error) => {
    assert.equal(error.statusCode, 409);
    assert.deepEqual(error.details, { code: "PATIENT_DAILY_VISIT_LIMIT", appointmentDate: date });
    return true;
  });
  assert.deepEqual(await snapshot(), before,
    "A rejected duplicate must preserve appointments, tickets, queue order, claims, notifications, and audits.");
}

async function history(patient, status, bookingPath = "APPOINTMENT", doctorIndex = 0) {
  return prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctors[doctorIndex].doctor.id,
    appointmentDate: asDate(today), startTime: "07:00", endTime: "07:30",
    source: "WALK_IN", bookingPath, status, bookedById: staff.id,
    ...(status === "COMPLETED" ? { completedAt: new Date(), diagnosis: "Preserved fictional diagnosis" } : {}),
  } });
}

async function expectOneConcurrentVisit(patientRecords, actions) {
  const before = await snapshot();
  const results = await Promise.allSettled(actions.map((action) => action()));
  const successes = results.filter(({ status }) => status === "fulfilled");
  const failures = results.filter(({ status }) => status === "rejected");
  assert.equal(successes.length, 1, "Exactly one same-date visit may commit.");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason.statusCode, 409);
  assert.equal(failures[0].reason.details?.code, "PATIENT_DAILY_VISIT_LIMIT");
  const value = successes[0].value;
  const saved = await prisma.appointment.findUniqueOrThrow({
    where: { id: value.appointmentId ?? value.id }, include: { queue: true },
  });
  const after = await snapshot();
  const queueDelta = saved.bookingPath === "SCHEDULE" ? 1 : 0;
  assert.equal(after.appointments - before.appointments, 1);
  assert.equal(after.queues - before.queues, queueDelta);
  assert.equal(after.priorityRequests, before.priorityRequests);
  assert.equal(after.notifications - before.notifications, queueDelta ? 1 : 3);
  const issued = (state) => state.sessions.reduce((sum, session) => sum + session.lastIssuedNumber, 0);
  assert.equal(issued(after) - issued(before), queueDelta);
  assert.equal(Boolean(saved.queue), Boolean(queueDelta));
  assert.equal(await prisma.appointment.count({ where: {
    patientId: { in: patientRecords.map((patient) => patient.patient.id) },
    appointmentDate: asDate(today),
  } }), 1, "The losing transaction must leave no extra visit under either linked record.");
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries(await Promise.all(
    ["DOCTOR", "DOCTOR_SECRETARY", "PATIENT", "OPD_STAFF"].map(async (code) =>
      [code, await prisma.role.findUniqueOrThrow({ where: { code } })]),
  ));
  staff = await createUser(roles.OPD_STAFF.id, "staff", { opdStaff: { create: {
    firstName: "Daily", lastName: "Staff", employeeNumber: `WDL-${tag}-staff`, contactNumber: "09990000001",
    position: "OPD Staff",
  } } });
  for (let index = 0; index < 2; index += 1) {
    const doctor = await createUser(roles.DOCTOR.id, `doctor-${index}`, { doctor: { create: {
      firstName: "Daily", lastName: `Doctor${index}`, contactNumber: `0999000002${index}`,
      licenseNumber: `WDL-${tag}-${index}`, specialization: "General Medicine",
    } } });
    doctors.push(doctor);
    doctorIds.push(doctor.doctor.id);
    secretaries.push(await createUser(roles.DOCTOR_SECRETARY.id, `secretary-${index}`, { doctorSecretary: { create: {
      assignedDoctorId: doctor.doctor.id, employeeNumber: `WDL-${tag}-${index}`,
      firstName: "Daily", lastName: "Secretary", contactNumber: `0999000003${index}`,
    } } }));
    await prisma.doctorSchedule.createMany({ data: [
      { date: today, startTime: "00:00", endTime: "13:00", bookingMethod: "SCHEDULE" },
      { date: today, startTime: "13:00", endTime: "23:59", bookingMethod: "APPOINTMENT" },
      { date: tomorrow, startTime: "09:00", endTime: "17:00", bookingMethod: "APPOINTMENT" },
    ].map(({ date, ...hours }) => ({
      doctorId: doctor.doctor.id, createdById: doctor.id, ...hours,
      dayOfWeek: weekdays[asDate(date).getUTCDay()], patientBookingOpensAt: "00:00",
      slotDurationMinutes: 30, maxPatients: 100, effectiveFrom: asDate(date), effectiveUntil: asDate(date),
    })) });
  }
  const patients = [];
  for (let index = 0; index < 18; index += 1) {
    patients.push(await createUser(roles.PATIENT.id, `patient-${index}`, { patient: { create: {
      firstName: "Fictional", lastName: `Patient${index}`, contactNumber: "09990000004",
      contactNumberNormalized: "9990000004", addressLine: "Disposable daily-limit fixture",
      dateOfBirth: asDate("1990-01-01"),
    } } }));
  }

  await check("a repeat walk-in at a different minute creates no second ticket", async () => {
    const first = await secretaryVisit(patients[0]);
    const saved = await prisma.appointment.findUniqueOrThrow({ where: { id: first.appointmentId } });
    assert.equal(saved.startTime, "12:00");
    mock.timers.setTime(new Date(`${today}T12:01:00+08:00`).getTime());
    await expectDailyLimit(() => secretaryVisit(patients[0], 0, { ...clinic(), priorityCategory: "SENIOR_CITIZEN" }));
  });
  await check("active visits block staff, secretary, and online submissions across doctors and methods", async () => {
    await expectDailyLimit(() => staffVisit(patients[0], clinic(1)));
    await expectDailyLimit(() => secretaryVisit(patients[0], 1, appointment(1)));
    await expectDailyLimit(() => bookPatientAppointment(patients[0].id, appointment(1)));
    await secretaryVisit(patients[1], 0, appointment(0));
    await expectDailyLimit(() => secretaryVisit(patients[1], 1));
    await expectDailyLimit(() => staffVisit(patients[1], appointment(1, "14:30")));
    await bookPatientAppointment(patients[2].id, clinic());
    await expectDailyLimit(() => staffVisit(patients[2], clinic(1)));
  });
  await check("an active visit does not block an appointment on the next date", async () => {
    const result = await secretaryVisit(patients[0], 1, appointment(1, "09:00", tomorrow));
    const saved = await prisma.appointment.findUniqueOrThrow({ where: { id: result.appointmentId } });
    assert.equal(saved.appointmentDate.toISOString().slice(0, 10), tomorrow);
    assert.equal(result.queueNumber, null);
  });
  await check("completed appointment follow-ups retain the existing method-specific daily rule", async () => {
    const completed = await history(patients[3], "COMPLETED");
    await expectDailyLimit(() => secretaryVisit(patients[3], 1));
    const followUp = await secretaryVisit(patients[3], 0, appointment(0, "15:00"));
    assert.equal(followUp.queueNumber, null);
    assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: completed.id } }), completed);
    await expectDailyLimit(() => secretaryVisit(patients[3], 1, appointment(1, "15:30")));
    await history(patients[4], "COMPLETED", "SCHEDULE");
    await expectDailyLimit(() => secretaryVisit(patients[4], 1));
    await expectDailyLimit(() => staffVisit(patients[4], appointment(1, "15:30")));
  });
  await check("no-show and expired visits continue to consume the patient's daily limit", async () => {
    for (const [index, status] of ["NO_SHOW", "EXPIRED"].entries()) {
      await history(patients[index + 5], status);
      await expectDailyLimit(() => secretaryVisit(patients[index + 5], 1));
      await expectDailyLimit(() => staffVisit(patients[index + 5], appointment(1, "15:30")));
    }
  });
  await check("cancelled and rejected visits permit replacement registration without changing history", async () => {
    const cancelled = await history(patients[7], "CANCELLED");
    const rejected = await history(patients[8], "REJECTED");
    assert.ok((await staffVisit(patients[7], clinic(1))).queueNumber);
    assert.equal((await secretaryVisit(patients[8], 1, appointment(1))).queueNumber, null);
    assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: cancelled.id } }), cancelled);
    assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: rejected.id } }), rejected);
  });
  await check("concurrent walk-ins for different doctors admit only one visit", () =>
    expectOneConcurrentVisit([patients[9]], [
      () => secretaryVisit(patients[9], 0), () => staffVisit(patients[9], clinic(1)),
    ]));
  await check("concurrent online and walk-in schedule bookings admit only one visit", () =>
    expectOneConcurrentVisit([patients[10]], [
      () => bookPatientAppointment(patients[10].id, clinic(0)), () => staffVisit(patients[10], clinic(1)),
    ]));
  await check("concurrent online appointments and walk-in queue admission share the same guard", () =>
    expectOneConcurrentVisit([patients[11]], [
      () => bookPatientAppointment(patients[11].id, appointment(1, "16:00")), () => secretaryVisit(patients[11]),
    ]));
  await check("separate patient records sharing a contact number may both join the queue", async () => {
    assert.equal(patients[12].patient.contactNumber, patients[13].patient.contactNumber);
    const first = await secretaryVisit(patients[12]);
    const second = await secretaryVisit(patients[13]);
    assert.notEqual(first.appointmentId, second.appointmentId);
    assert.equal(second.queueNumber, first.queueNumber + 1);
  });
  await check("verified linked records share the visit limit in both registration directions", async () => {
    await prisma.patientRecordAccess.create({ data: {
      userId: patients[14].id, patientId: patients[15].patient.id, verifiedById: staff.id,
    } });
    const previousRecordVisit = await history(patients[15], "CONFIRMED");
    await expectDailyLimit(() => secretaryVisit(patients[14], 1));
    await expectDailyLimit(() => bookPatientAppointment(patients[14].id, appointment(1, "16:30")));
    await prisma.appointment.update({ where: { id: previousRecordVisit.id }, data: { status: "CANCELLED" } });
    await secretaryVisit(patients[14]);
    await expectDailyLimit(() => staffVisit(patients[15], clinic(1)));
  });
  await check("concurrent walk-ins selecting different linked records admit only one visit", async () => {
    await prisma.patientRecordAccess.create({ data: {
      userId: patients[16].id, patientId: patients[17].patient.id, verifiedById: staff.id,
    } });
    await expectOneConcurrentVisit([patients[16], patients[17]], [
      () => secretaryVisit(patients[16]), () => staffVisit(patients[17], clinic(1)),
    ]);
  });
  console.log(`${checks} walk-in daily-visit checks passed in a disposable database.`);
} finally {
  await prisma.$disconnect();
  mock.timers.reset();
}

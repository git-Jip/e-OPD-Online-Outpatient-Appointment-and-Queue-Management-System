import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { bookPatientAppointment } from "../../src/services/appointmentService.js";

assert.equal(env.NODE_ENV, "test");
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false, "Fictional visits must not send SMS.");
const tag = crypto.randomUUID().slice(0, 8);
const stamp = Date.now().toString().slice(-8);
const today = getBusinessDateText();
// Keep both same-day methods available without depending on the wall clock.
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T12:00:00+08:00`) });
const asDate = (date) => new Date(`${date}T00:00:00.000Z`);
const dateAfter = (days) => {
  const date = asDate(today);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const tomorrow = dateAfter(1);
const followingDay = dateAfter(2);
const weekdays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const userIds = [];
const doctorIds = [];
const patientIds = [];
const secretaryUserIds = [];
let checks = 0;

async function createUser(roleId, name, profile, include = {}) {
  const user = await prisma.user.create({ data: {
    roleId, email: `daily-visit-${tag}-${name}@eopd.test`,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
  }, include });
  userIds.push(user.id);
  return user;
}

async function snapshot() {
  const [appointments, queues, notifications, priorityRequests, numbers] = await Promise.all([
    prisma.appointment.count({ where: { doctorId: { in: doctorIds } } }),
    prisma.queue.count({ where: { queueSession: { doctorId: { in: doctorIds } } } }),
    prisma.notification.count({ where: { userId: { in: userIds } } }),
    prisma.priorityRequest.count({ where: { patientId: { in: patientIds } } }),
    prisma.queueSession.findMany({ where: { doctorId: { in: doctorIds } },
      select: { doctorId: true, lastIssuedNumber: true }, orderBy: { doctorId: "asc" } }),
  ]);
  return { appointments, queues, notifications, priorityRequests, numbers };
}

async function expectDailyLimit(patient, input) {
  const before = await snapshot();
  await assert.rejects(bookPatientAppointment(patient.id, { ...input, priorityCategory: "SENIOR_CITIZEN" }), (error) => {
    assert.equal(error.statusCode, 409);
    assert.equal(error.message, "You already have a visit on this date. You can book another day.");
    assert.deepEqual(error.details, { code: "PATIENT_DAILY_VISIT_LIMIT", appointmentDate: input.appointmentDate });
    return true;
  });
  assert.deepEqual(await snapshot(), before, "A rejected second visit must not issue queue numbers, create claims, or send extra notifications.");
  checks += 1;
}

try {
  await ensureSystemRoles();
  const [doctorRole, patientRole, secretaryRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
  ]);
  const doctors = [];
  for (let index = 0; index < 2; index += 1) {
    const doctor = await createUser(doctorRole.id, `doctor-${index}`, { doctor: { create: {
      firstName: "Daily", lastName: "Doctor", contactNumber: `09${index}${stamp}`,
      licenseNumber: `DAILY-${tag}-${index}`, specialization: "General Medicine",
    } } }, { doctor: true });
    doctors.push(doctor);
    doctorIds.push(doctor.doctor.id);
    const secretary = await createUser(secretaryRole.id, `secretary-${index}`, { doctorSecretary: { create: {
      assignedDoctorId: doctor.doctor.id, employeeNumber: `DAILY-${tag}-${index}`,
      firstName: "Daily", lastName: "Secretary", contactNumber: `08${index}${stamp}`,
    } } });
    secretaryUserIds.push(secretary.id);
    await prisma.doctorSchedule.createMany({ data: [
      { day: today, startTime: "00:00", endTime: "13:00", bookingMethod: "SCHEDULE" },
      { day: today, startTime: "13:00", endTime: "23:59", bookingMethod: "APPOINTMENT" },
      { day: tomorrow, startTime: "09:00", endTime: "17:00", bookingMethod: "APPOINTMENT" },
      { day: followingDay, startTime: "09:00", endTime: "17:00", bookingMethod: "APPOINTMENT" },
    ].map(({ day, ...hours }) => ({
      doctorId: doctor.doctor.id, createdById: doctor.id, ...hours,
      dayOfWeek: weekdays[asDate(day).getUTCDay()], patientBookingOpensAt: "00:00",
      slotDurationMinutes: 30, maxPatients: 100, effectiveFrom: asDate(day), effectiveUntil: asDate(day),
    })) });
  }
  const patients = [];
  for (let index = 0; index < 15; index += 1) {
    const patient = await createUser(patientRole.id, `patient-${index}`, { patient: { create: {
      firstName: "Daily", lastName: "Patient", contactNumber: `095${stamp}`,
      addressLine: "Isolated daily-visit fixture", dateOfBirth: asDate("1990-01-01"),
    } } }, { patient: true });
    patients.push(patient);
    patientIds.push(patient.patient.id);
  }
  const clinic = (doctorIndex = 0) => ({
    doctorId: doctors[doctorIndex].doctor.id, appointmentDate: today,
    bookingPath: "SCHEDULE", reasonForVisit: "Daily clinic registration check",
  });
  const appointment = (doctorIndex = 0, date = today, startTime = "14:00") => ({
    doctorId: doctors[doctorIndex].doctor.id, appointmentDate: date,
    bookingPath: "APPOINTMENT", startTime, reasonForVisit: "Daily appointment registration check",
  });

  const firstClinic = await bookPatientAppointment(patients[0].id, clinic(0));
  assert.equal(firstClinic.status, "IN_QUEUE");
  await expectDailyLimit(patients[0], appointment(0));
  await expectDailyLimit(patients[0], appointment(1));
  await expectDailyLimit(patients[0], clinic(1));
  const anotherDate = await bookPatientAppointment(patients[0].id, appointment(1, tomorrow));
  assert.equal(anotherDate.appointmentDate, tomorrow, "An existing visit must not block another date.");

  const firstAppointment = await bookPatientAppointment(patients[1].id, appointment(0));
  assert.equal(firstAppointment.status, "CONFIRMED");
  await expectDailyLimit(patients[1], clinic(0));
  await expectDailyLimit(patients[1], clinic(1));
  await expectDailyLimit(patients[1], appointment(1, today, "15:00"));
  await bookPatientAppointment(patients[2].id, appointment(0, tomorrow, "09:00"));
  await expectDailyLimit(patients[2], appointment(1, tomorrow, "11:00"));
  await bookPatientAppointment(patients[2].id, appointment(1, followingDay, "10:00"));

  async function historicalVisit(patient, status = "COMPLETED", bookingPath = "APPOINTMENT", doctorIndex = 0) {
    return prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctors[doctorIndex].doctor.id,
      appointmentDate: asDate(today), startTime: "07:00", endTime: "07:30",
      source: "ONLINE", bookingPath, status, bookedById: patient.id,
      ...(status === "COMPLETED" ? { completedAt: new Date(), diagnosis: "Completed consultation history" } : {}),
    } });
  }

  const completedAppointment = await historicalVisit(patients[3]);
  await expectDailyLimit(patients[3], clinic(1));
  const followUp = await bookPatientAppointment(patients[3].id, appointment(0, today, "14:30"));
  assert.equal(followUp.status, "CONFIRMED", "A completed appointment must allow a later appointment with the same doctor.");
  assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: completedAppointment.id } }), completedAppointment,
    "Rebooking must preserve the completed consultation and its diagnosis.");
  await expectDailyLimit(patients[3], appointment(1, today, "16:00"));
  await bookPatientAppointment(patients[3].id, appointment(1, tomorrow, "12:00"));
  checks += 1;

  for (const [index, status] of ["NO_SHOW", "EXPIRED"].entries()) {
    const patient = patients[index + 4];
    await historicalVisit(patient, status);
    await expectDailyLimit(patient, appointment(1, today, "16:00"));
  }
  for (const [index, status] of ["CANCELLED", "REJECTED"].entries()) {
    const patient = patients[index + 6];
    const historical = await prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctors[0].doctor.id,
      appointmentDate: asDate(today), startTime: "07:30", endTime: "08:00",
      source: "ONLINE", bookingPath: "APPOINTMENT", status, bookedById: patient.id,
    } });
    const replacement = await bookPatientAppointment(patient.id, appointment(1, today, index ? "15:30" : "15:00"));
    assert.equal(replacement.status, "CONFIRMED", `${status} must allow a replacement visit on the selected date.`);
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: historical.id } })).status, status);
    checks += 1;
  }

  async function expectOneConcurrentVisit(patient, inputs) {
    const before = await snapshot();
    const previousVisits = await prisma.appointment.count({
      where: { patientId: patient.patient.id, appointmentDate: asDate(inputs[0].appointmentDate) },
    });
    const results = await Promise.allSettled(inputs.map((input) => bookPatientAppointment(patient.id, input)));
    const successes = results.filter(({ status }) => status === "fulfilled");
    const failures = results.filter(({ status }) => status === "rejected");
    assert.equal(successes.length, 1, "Only one same-date request may commit, including requests for different doctors.");
    assert.equal(failures.length, 1);
    assert.equal(failures[0].reason.statusCode, 409);
    assert.equal(failures[0].reason.details?.code, "PATIENT_DAILY_VISIT_LIMIT");
    const winner = successes[0].value;
    const after = await snapshot();
    const joinsQueue = winner.bookingPath === "SCHEDULE";
    assert.equal(after.appointments - before.appointments, 1);
    assert.equal(after.queues - before.queues, joinsQueue ? 1 : 0);
    assert.equal(after.notifications - before.notifications, joinsQueue ? 1 : 3,
      "Only the winning visit may notify: its patient, plus doctor and assigned secretary for an appointment.");
    const winningDoctorIndex = doctorIds.indexOf(winner.doctor.id);
    assert.ok(winningDoctorIndex >= 0);
    const notifications = await prisma.notification.findMany({
      where: { appointmentId: winner.id }, select: { userId: true },
    });
    assert.deepEqual(notifications.map(({ userId }) => userId).sort(),
      (joinsQueue ? [patient.id] : [patient.id, doctors[winningDoctorIndex].id, secretaryUserIds[winningDoctorIndex]]).sort(),
      "Every notification must belong to the winning visit's expected recipients.");
    assert.equal(after.priorityRequests, before.priorityRequests);
    assert.equal(after.numbers.reduce((sum, row) => sum + row.lastIssuedNumber, 0) -
      before.numbers.reduce((sum, row) => sum + row.lastIssuedNumber, 0), joinsQueue ? 1 : 0);
    assert.equal(await prisma.appointment.count({ where: { patientId: patient.patient.id, appointmentDate: asDate(inputs[0].appointmentDate) } }), previousVisits + 1);
    checks += 1;
  }
  await expectOneConcurrentVisit(patients[8], [clinic(0), appointment(1, today, "17:00")]);
  await expectOneConcurrentVisit(patients[9], [appointment(0, followingDay, "11:00"), appointment(1, followingDay, "11:00")]);
  const separateDates = await Promise.all([
    bookPatientAppointment(patients[10].id, appointment(0, today, "18:00")),
    bookPatientAppointment(patients[10].id, appointment(1, tomorrow, "11:00")),
  ]);
  assert.deepEqual(separateDates.map(({ appointmentDate }) => appointmentDate).sort(), [today, tomorrow].sort(),
    "Serializing one patient's bookings must still allow concurrent bookings on different dates.");

  await historicalVisit(patients[11], "COMPLETED", "SCHEDULE");
  await expectDailyLimit(patients[11], appointment(1, today, "18:30"));
  await expectDailyLimit(patients[11], clinic(1));

  await historicalVisit(patients[12]);
  await historicalVisit(patients[12], "CONFIRMED", "APPOINTMENT", 1);
  await expectDailyLimit(patients[12], appointment(0, today, "19:00"));

  await historicalVisit(patients[13]);
  await expectOneConcurrentVisit(patients[13], [appointment(0, today, "17:30"), appointment(1, today, "17:30")]);

  await historicalVisit(patients[14]);
  await historicalVisit(patients[14], "COMPLETED", "APPOINTMENT", 1);
  const anotherDoctorFollowUp = await bookPatientAppointment(patients[14].id, appointment(1, today, "18:30"));
  assert.equal(anotherDoctorFollowUp.status, "CONFIRMED", "Completed appointments must allow booking a later time with another doctor.");
  assert.equal(await prisma.appointment.count({ where: { patientId: patients[14].patient.id, status: "COMPLETED" } }), 2);
  checks += 1;
  console.log(`${checks} daily-visit limit checks passed across doctors, methods, dates, terminal states, and concurrent requests without extra queue or notification writes.`);
} finally {
  if (userIds.length) {
    await prisma.archive.deleteMany({ where: { entityType: "PATIENT", entityId: { in: patientIds } } });
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
  }
  if (doctorIds.length) {
    await prisma.priorityRequest.deleteMany({ where: { patientId: { in: patientIds } } });
    await prisma.queue.deleteMany({ where: { queueSession: { doctorId: { in: doctorIds } } } });
    await prisma.queueSession.deleteMany({ where: { doctorId: { in: doctorIds } } });
    await prisma.appointment.deleteMany({ where: { doctorId: { in: doctorIds } } });
    await prisma.doctorSchedule.deleteMany({ where: { doctorId: { in: doctorIds } } });
  }
  if (secretaryUserIds.length) await prisma.user.deleteMany({ where: { id: { in: secretaryUserIds } } });
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
  mock.timers.reset();
}

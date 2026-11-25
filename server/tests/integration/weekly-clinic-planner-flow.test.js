import assert from "node:assert/strict";
import { mock } from "node:test";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { getDoctorAvailability, getDoctorMonthlyAvailability, getDoctorAppointmentWindows, getDoctorScheduleWindows } from "../../src/services/doctorService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const password = "WeeklyPlanner123!";
const today = getBusinessDateText();
const dateAfter = (days) => {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const mondayOnOrAfter = (text) => {
  const date = new Date(`${text}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + (1 - date.getUTCDay() + 7) % 7);
  return date.toISOString().slice(0, 10);
};
const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const session = (dayOfWeek, startTime = "08:00", endTime = "10:00", bookingMethod = "APPOINTMENT") => ({
  dayOfWeek, startTime, endTime, bookingMethod,
  patientBookingOpensAt: "06:00", slotDurationMinutes: 30,
  maxPatients: 1, effectiveFrom: today, effectiveUntil: "", isActive: true,
});
let server;
let baseUrl;
let doctorId;
const userIds = [];

async function request(path, token, body, method = "POST", expectedStatus = 201) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  assert.equal(response.status, expectedStatus, `${method} ${path}: ${result.message}`);
  return result;
}

try {
  await ensureSystemRoles();
  const [doctorRole, secretaryRole, patientRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
  ]);
  const passwordHash = await hash(password, 4);
  const doctor = await prisma.user.create({
    data: {
      email: `weekly-doctor-${stamp}@eopd.test`, passwordHash, roleId: doctorRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      doctor: { create: {
        firstName: "Weekly", lastName: "Doctor", contactNumber: `081${stamp}`,
        licenseNumber: `WEEK-${stamp}`, specialization: "General Medicine", roomNumber: "OPD-3",
      } },
    }, include: { doctor: true },
  });
  userIds.push(doctor.id);
  doctorId = doctor.doctor.id;
  const secretary = await prisma.user.create({
    data: {
      email: `weekly-secretary-${stamp}@eopd.test`, passwordHash, roleId: secretaryRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      doctorSecretary: { create: {
        firstName: "Weekly", lastName: "Secretary", contactNumber: `082${stamp}`,
        employeeNumber: `WEEK-${stamp}`, position: "Secretary", assignedDoctorId: doctorId,
      } },
    },
  });
  userIds.push(secretary.id);
  const patient = await prisma.user.create({
    data: {
      email: `weekly-patient-${stamp}@eopd.test`, passwordHash, roleId: patientRole.id,
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      patient: { create: {
        firstName: "Weekly", lastName: "Patient", contactNumber: `083${stamp}`,
        addressLine: "Balayan", dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
      } },
    }, include: { patient: true },
  });
  userIds.push(patient.id);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const doctorLogin = await request("/auth/login", null, { email: doctor.email, password }, "POST", 200);
  const secretaryLogin = await request("/auth/login", null, { email: secretary.email, password }, "POST", 200);
  const patientLogin = await request("/auth/login", null, { email: patient.email, password }, "POST", 200);
  const token = doctorLogin.accessToken;

  const week = days.flatMap((day) => [session(day), session(day, "13:00", "15:00", "SCHEDULE")]);
  const saved = await request("/doctor/schedules/batch", secretaryLogin.accessToken, { schedules: week });
  assert.equal(saved.schedules.length, 14);
  assert.equal(new Set(saved.schedules.map((item) => item.id)).size, 14);
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId } }), 14);

  // A conflict discovered after a valid first row must leave the whole batch unsaved.
  const conflict = await request("/doctor/schedules/batch", token, { schedules: [
    session("MONDAY", "17:00", "18:00"), session("FRIDAY", "09:00", "11:00"),
  ] }, "POST", 409);
  assert.equal(conflict.details.code, "SCHEDULE_REPLACEMENT_REQUIRED");
  assert.equal(conflict.details.schedules.length, 4);
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId, startTime: "17:00" } }), 0);
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId } }), 14);

  // Two new rows also conflict with each other before any part is committed.
  await request("/doctor/schedules/batch", token, { schedules: [
    session("MONDAY", "18:00", "20:00"), session("MONDAY", "19:00", "21:00"),
  ] }, "POST", 409);
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId } }), 14);

  await request("/doctor/schedules/batch", token, { schedules: [] }, "POST", 400);
  await request("/doctor/schedules/batch", token, { schedules: [...week, session("MONDAY", "17:00", "18:00")] }, "POST", 400);
  await request("/doctor/schedules/batch", token, { schedules: [session("MONDAY", "16:00", "17:00", "BOTH")] }, "POST", 400);
  await request("/doctor/schedules", token, session("MONDAY", "16:00", "17:00", "BOTH"), "POST", 400);
  await request("/doctor/schedules", token, session("MONDAY", "16:00", "16:15"), "POST", 400);

  // Concurrent batch and single saves share the same overlap protection.
  const race = await Promise.all([
    ["/doctor/schedules/batch", { schedules: [session("TUESDAY", "18:00", "20:00")] }],
    ["/doctor/schedules", session("TUESDAY", "19:00", "21:00")],
  ].map(async ([path, body]) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    await response.json();
    return response.status;
  }));
  assert.deepEqual(race.sort(), [201, 409]);
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId, dayOfWeek: "TUESDAY", startTime: { gte: "18:00" } } }), 1);

  // Legacy mixed schedules remain readable; editing chooses one method and preserves visits.
  const legacy = await prisma.doctorSchedule.create({ data: {
    ...session("WEDNESDAY", "16:00", "17:00", "BOTH"),
    effectiveFrom: new Date(`${today}T00:00:00.000Z`), effectiveUntil: null,
    doctorId, createdById: doctor.id,
  } });
  const appointment = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId, scheduleId: legacy.id,
    appointmentDate: new Date(`${today}T00:00:00.000Z`), startTime: "16:00", endTime: "16:30",
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "CONFIRMED", bookedById: patient.id,
  } });
  const listed = await request("/doctor/schedules", token, null, "GET", 200);
  assert.equal(listed.schedules.find((item) => item.id === legacy.id).bookingMethod, "BOTH");
  await request(`/doctor/schedules/${legacy.id}`, token, session("WEDNESDAY", "16:00", "17:00", "BOTH"), "PUT", 400);
  await request(`/doctor/schedules/${legacy.id}`, token, session("WEDNESDAY", "16:00", "17:00"), "PUT", 200);
  const preserved = await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
  assert.equal(preserved.status, "CONFIRMED");
  assert.equal(preserved.scheduleId, legacy.id);

  // Replacing a limited period keeps the old hours before it and resumes them after it.
  const monday = saved.schedules.find((item) => item.dayOfWeek === "MONDAY" && item.startTime === "08:00");
  const oldVisit = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId, scheduleId: monday.id,
    appointmentDate: new Date(`${mondayOnOrAfter(dateAfter(7))}T00:00:00.000Z`), startTime: "08:00", endTime: "08:30",
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "IN_QUEUE", bookedById: patient.id,
  } });
  const keptQueueSession = await prisma.queueSession.create({ data: {
    doctorId, queueDate: oldVisit.appointmentDate, openedById: doctor.id, lastIssuedNumber: 1,
  } });
  const keptQueue = await prisma.queue.create({ data: {
    queueSessionId: keptQueueSession.id, appointmentId: oldVisit.id,
    patientId: patient.patient.id, queueNumber: 1, status: "WAITING", createdById: doctor.id,
  } });
  const unmatchedVisit = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId, scheduleId: monday.id,
    appointmentDate: oldVisit.appointmentDate, startTime: "09:30", endTime: "10:00",
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "CONFIRMED", bookedById: patient.id,
  } });
  const laterVisit = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId, scheduleId: monday.id,
    appointmentDate: new Date(`${mondayOnOrAfter(dateAfter(15))}T00:00:00.000Z`), startTime: "08:00", endTime: "08:30",
    source: "ONLINE", bookingPath: "APPOINTMENT", status: "CONFIRMED", bookedById: patient.id,
  } });
  const replacement = [
    { ...session("MONDAY", "08:00", "09:00"), effectiveFrom: dateAfter(7), effectiveUntil: dateAfter(14) },
    { ...session("MONDAY", "13:00", "17:00", "SCHEDULE"), effectiveFrom: dateAfter(7), effectiveUntil: dateAfter(14) },
  ];
  const untouched = await prisma.doctorSchedule.findMany({ where: { doctorId, dayOfWeek: { not: "MONDAY" } }, orderBy: { id: "asc" } });
  const beforeReplacement = await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } });
  const preview = await request("/doctor/schedules/batch", token, { schedules: replacement }, "POST", 409);
  assert.equal(preview.details.code, "SCHEDULE_REPLACEMENT_REQUIRED");
  assert.equal(preview.details.schedules.length, 2);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), beforeReplacement);
  await request("/doctor/schedules/batch", token, { schedules: replacement, replacementToken: preview.details.replacementToken });
  const mondayRows = await prisma.doctorSchedule.findMany({ where: { doctorId, dayOfWeek: "MONDAY" }, orderBy: [{ effectiveFrom: "asc" }, { startTime: "asc" }] });
  assert.equal(mondayRows.length, 6);
  assert.deepEqual(mondayRows.map((item) => [item.startTime, item.endTime, item.effectiveFrom.toISOString().slice(0, 10), item.effectiveUntil?.toISOString().slice(0, 10) ?? null]), [
    ["08:00", "10:00", today, dateAfter(6)], ["13:00", "15:00", today, dateAfter(6)],
    ["08:00", "09:00", dateAfter(7), dateAfter(14)], ["13:00", "17:00", dateAfter(7), dateAfter(14)],
    ["08:00", "10:00", dateAfter(15), null], ["13:00", "15:00", dateAfter(15), null],
  ]);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId, dayOfWeek: { not: "MONDAY" } }, orderBy: { id: "asc" } }), untouched);
  const keptVisit = await prisma.appointment.findUniqueOrThrow({ where: { id: oldVisit.id } });
  assert.equal(keptVisit.status, "IN_QUEUE");
  assert.equal(keptVisit.startTime, "08:00");
  assert.equal(keptVisit.endTime, "08:30");
  const fittedSession = mondayRows.find((item) => item.startTime === "08:00" && item.effectiveFrom.toISOString().slice(0, 10) === dateAfter(7));
  const laterSession = mondayRows.find((item) => item.startTime === "08:00" && item.effectiveFrom.toISOString().slice(0, 10) === dateAfter(15));
  assert.equal(keptVisit.scheduleId, fittedSession.id);
  const keptLaterVisit = await prisma.appointment.findUniqueOrThrow({ where: { id: laterVisit.id } });
  assert.equal(keptLaterVisit.scheduleId, laterSession.id);
  assert.equal(keptLaterVisit.status, "CONFIRMED");
  const keptUnmatchedVisit = await prisma.appointment.findUniqueOrThrow({ where: { id: unmatchedVisit.id } });
  assert.equal(keptUnmatchedVisit.scheduleId, null);
  assert.equal(keptUnmatchedVisit.startTime, "09:30");
  assert.equal(keptUnmatchedVisit.endTime, "10:00");
  assert.equal(keptUnmatchedVisit.status, "CONFIRMED");
  assert.deepEqual(await prisma.queue.findUniqueOrThrow({ where: { id: keptQueue.id } }), keptQueue);
  const otherLaneVisit = await prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId, appointmentDate: oldVisit.appointmentDate,
    startTime: "13:00", endTime: "13:30", bookingPath: "SCHEDULE", source: "ONLINE", status: "CONFIRMED", bookedById: patient.id,
  } });
  await request("/doctor/appointment-cancellations", token, { scheduleId: laterSession.id, appointmentDate: laterVisit.appointmentDate.toISOString().slice(0, 10), reason: "Clinic staffing changed." }, "POST", 200);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: laterVisit.id } })).status, "CANCELLED");
  assert.equal(await prisma.notification.count({ where: { appointmentId: laterVisit.id, type: "DOCTOR_CANCELLATION", channel: "IN_APP" } }), 1);
  const cancelledDate = oldVisit.appointmentDate.toISOString().slice(0, 10);
  const closure = await request("/doctor/appointment-cancellations", secretaryLogin.accessToken, {
    scheduleId: fittedSession.id, appointmentDate: cancelledDate, reason: "Doctor unavailable.",
  }, "POST", 200);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: oldVisit.id } })).status, "CANCELLED");
  assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: keptQueue.id } })).status, "CANCELLED");
  assert.equal(await prisma.notification.count({ where: { appointmentId: oldVisit.id, type: "DOCTOR_CANCELLATION", channel: "IN_APP" } }), 1);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: unmatchedVisit.id } })).status, "CANCELLED", "Date cancellation must include visits without a schedule link.");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: otherLaneVisit.id } })).status, "CANCELLED", "Date cancellation closes both booking lanes.");
  assert.equal(closure.clinicDateCancelled, true);
  assert.match(closure.message, /closed to new bookings/u);
  const availability = await getDoctorAvailability(doctorId, cancelledDate);
  assert.equal(availability.hasClinicSchedule, false);
  assert.deepEqual(availability.methods, []);
  assert.deepEqual(availability.appointmentSlots, []);
  assert.deepEqual(availability.slots, []);
  const monthlyDay = (await getDoctorMonthlyAvailability(doctorId, cancelledDate.slice(0, 7))).days.find(day => day.date === cancelledDate);
  assert.deepEqual(monthlyDay.methods, []);
  assert.deepEqual(monthlyDay.appointmentSlots, []);
  assert.deepEqual(await getDoctorAppointmentWindows(doctorId, cancelledDate), []);
  assert.deepEqual(await getDoctorScheduleWindows(doctorId, cancelledDate), []);
  for (const bookingPath of ["APPOINTMENT", "SCHEDULE"]) {
    await request("/patient/appointments", patientLogin.accessToken, {
      doctorId, appointmentDate: cancelledDate, startTime: "08:00", bookingPath, reasonForVisit: "Cancelled clinic date",
    }, "POST", 409);
  }
  const emptyDate = mondayOnOrAfter(dateAfter(42));
  assert.equal(await prisma.appointment.count({ where: { doctorId, appointmentDate: new Date(`${emptyDate}T00:00:00.000Z`) } }), 0);
  const emptyClosure = await request("/doctor/appointment-cancellations", token, {
    scheduleId: laterSession.id, appointmentDate: emptyDate, reason: "Doctor unavailable.",
  }, "POST", 200);
  assert.equal(emptyClosure.cancelledAppointments, 0);
  assert.deepEqual((await getDoctorAvailability(doctorId, emptyDate)).methods, []);
  await request("/doctor/appointment-cancellations", token, { scheduleId: laterSession.id, appointmentDate: emptyDate, reason: "Doctor unavailable." }, "POST", 409);

  // Tokens bind the current stored hours and the exact proposed settings.
  const wednesdayDraft = [session("WEDNESDAY", "09:00", "11:00")];
  const wednesdayPreview = await request("/doctor/schedules/batch", token, { schedules: wednesdayDraft }, "POST", 409);
  const changedSchedule = saved.schedules.find((item) => item.dayOfWeek === "WEDNESDAY" && item.startTime === "08:00");
  await request(`/doctor/schedules/${changedSchedule.id}`, token, { ...session("WEDNESDAY"), patientBookingOpensAt: "07:00" }, "PUT", 200);
  const freshState = await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } });
  const changedPreview = await request("/doctor/schedules/batch", token, { schedules: wednesdayDraft, replacementToken: wednesdayPreview.details.replacementToken }, "POST", 409);
  assert.equal(changedPreview.details.changed, true);
  assert.notEqual(changedPreview.details.replacementToken, wednesdayPreview.details.replacementToken);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), freshState);
  const changedDraftPreview = await request("/doctor/schedules/batch", token, { schedules: [session("WEDNESDAY", "10:00", "12:00")], replacementToken: changedPreview.details.replacementToken }, "POST", 409);
  assert.notEqual(changedDraftPreview.details.replacementToken, changedPreview.details.replacementToken);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), freshState);

  // A concurrent new session is either created after replacement or forces a fresh preview.
  const racingDraft = [session("WEDNESDAY", "06:00", "07:00")];
  const racingPreview = await request("/doctor/schedules/batch", token, { schedules: racingDraft }, "POST", 409);
  const concurrent = await Promise.all([
    ["/doctor/schedules/batch", { schedules: racingDraft, replacementToken: racingPreview.details.replacementToken }],
    ["/doctor/schedules", session("WEDNESDAY", "20:00", "21:00")],
  ].map(async ([path, body]) => {
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: {
      "Content-Type": "application/json", Authorization: `Bearer ${token}`,
    }, body: JSON.stringify(body) });
    await response.json();
    return response.status;
  }));
  assert.equal(concurrent[1], 201);
  assert.ok([201, 409].includes(concurrent[0]));
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId, dayOfWeek: "WEDNESDAY", startTime: "20:00" } }), 1);

  // Full replacement handles exact date/start keys and includes inactive rows in the preview.
  const exactDraft = [session("MONDAY", "08:00", "12:00")];
  const exactPreview = await request("/doctor/schedules/batch", token, { schedules: exactDraft }, "POST", 409);
  await request("/doctor/schedules/batch", token, { schedules: exactDraft, replacementToken: exactPreview.details.replacementToken });
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId, dayOfWeek: "MONDAY" } }), 1);
  await request("/doctor/schedules", token, { ...session("SUNDAY", "06:00", "07:00"), isActive: false });
  const inactiveDraft = [session("SUNDAY", "06:00", "09:00")];
  const inactivePreview = await request("/doctor/schedules/batch", token, { schedules: inactiveDraft }, "POST", 409);
  assert.equal(inactivePreview.details.schedules.length, 3);
  assert.ok(inactivePreview.details.schedules.some((item) => item.isActive === false));
  await request("/doctor/schedules/batch", secretaryLogin.accessToken, { schedules: inactiveDraft, replacementToken: inactivePreview.details.replacementToken });
  assert.equal(await prisma.doctorSchedule.count({ where: { doctorId, dayOfWeek: "SUNDAY" } }), 1);

  // A failure while preserving an outside segment rolls back removed rows and visit links too.
  await request("/doctor/schedules", token, { ...session("FRIDAY", "08:00", "10:00"), effectiveFrom: dateAfter(15), isActive: false });
  const rollbackDraft = [{ ...session("FRIDAY", "18:00", "19:00"), effectiveFrom: dateAfter(7), effectiveUntil: dateAfter(14) }];
  const rollbackPreview = await request("/doctor/schedules/batch", token, { schedules: rollbackDraft }, "POST", 409);
  const rollbackBefore = await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } });
  const visitsBefore = await prisma.appointment.findMany({ where: { doctorId }, orderBy: { id: "asc" } });
  await request("/doctor/schedules/batch", token, { schedules: rollbackDraft, replacementToken: rollbackPreview.details.replacementToken }, "POST", 409);
  assert.deepEqual(await prisma.doctorSchedule.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), rollbackBefore);
  assert.deepEqual(await prisma.appointment.findMany({ where: { doctorId }, orderBy: { id: "asc" } }), visitsBefore);
  await request("/doctor/schedules/batch", token, { schedules: [session("THURSDAY"), { ...session("THURSDAY", "13:00", "14:00"), effectiveFrom: dateAfter(1) }] }, "POST", 400);

  const clinicDate = mondayOnOrAfter(dateAfter(28));
  const clinicDay = new Date(`${clinicDate}T00:00:00.000Z`);
  await request("/doctor/schedules", token, { ...session("MONDAY", "15:00", "17:00", "SCHEDULE"), effectiveFrom: clinicDate });
  assert.ok((await getDoctorAppointmentWindows(doctorId, clinicDate)).length > 0);
  assert.ok((await getDoctorScheduleWindows(doctorId, clinicDate)).length > 0);
  const clinicSession = await prisma.queueSession.create({ data: { doctorId, queueDate: clinicDay, openedById: doctor.id, lastIssuedNumber: 3 } });
  const createVisit = (bookingPath, status, startTime, endTime) => prisma.appointment.create({ data: {
    doctorId, appointmentDate: clinicDay, patientId: patient.patient.id, bookedById: patient.id,
    source: "ONLINE", bookingPath, status, startTime, endTime,
  } });
  const booked = await createVisit("APPOINTMENT", "CONFIRMED", "08:00", "08:30");
  const queued = await createVisit("SCHEDULE", "IN_QUEUE", "15:00", "15:30");
  const serving = await createVisit("SCHEDULE", "IN_CONSULTATION", "15:30", "16:00");
  const absent = await createVisit("SCHEDULE", "NO_SHOW", "16:00", "16:30");
  const createQueue = (visit, status, queueNumber) => prisma.queue.create({ data: {
    queueSessionId: clinicSession.id, appointmentId: visit.id, patientId: patient.patient.id,
    status, queueNumber, createdById: secretary.id,
  } });
  const waitingQueue = await createQueue(queued, "WAITING", 1);
  const servingQueue = await createQueue(serving, "SERVING", 2);
  const skippedQueue = await createQueue(absent, "SKIPPED", 3);
  const secretaryToken = secretaryLogin.accessToken;
  for (const [index, accessToken] of [token, secretaryToken].entries()) {
    const appointmentDate = dateAfter(60 + index);
    const visitDate = new Date(`${appointmentDate}T00:00:00.000Z`);
    const dateVisit = (bookingPath, status, startTime, endTime) => prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId, appointmentDate: visitDate, bookedById: patient.id,
      source: "ONLINE", bookingPath, status, startTime, endTime,
    } });
    const first = await dateVisit("APPOINTMENT", "CONFIRMED", "08:00", "08:30");
    const second = await dateVisit("APPOINTMENT", "PENDING", "08:30", "09:00");
    const queueVisit = await dateVisit("SCHEDULE", "CONFIRMED", "13:00", "13:30");
    const completed = await dateVisit("APPOINTMENT", "COMPLETED", "09:00", "09:30");
    const input = { appointmentDate, bookingPath: "APPOINTMENT" };
    const rejected = await request("/doctor/appointment-cancellations", accessToken, { ...input, reason: " \t " }, "POST", 400);
    assert.deepEqual(rejected.errors, [{ field: "reason", message: "Enter a cancellation reason." }]);
    assert.equal(await prisma.appointment.count({ where: { id: { in: [first.id, second.id] }, status: "CANCELLED" } }), 0);
    const reason = "Clinic staffing changed unexpectedly.";
    const bulk = await request("/doctor/appointment-cancellations", accessToken, { ...input, reason: ` ${reason} ` }, "POST", 200);
    assert.equal(bulk.cancelledAppointments, 2);
    assert.equal(await prisma.appointment.count({ where: { id: { in: [first.id, second.id] }, status: "CANCELLED", cancellationReason: reason } }), 2);
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: queueVisit.id } })).status, "CONFIRMED");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: completed.id } })).status, "COMPLETED");
    assert.equal(await prisma.scheduleException.count({ where: { doctorId, exceptionDate: visitDate } }), 0);
    assert.equal(await prisma.notification.count({ where: {
      appointmentId: { in: [first.id, second.id] }, type: "DOCTOR_CANCELLATION", channel: "IN_APP", message: { contains: reason },
    } }), 2);
  }

  const clinicBoard = `/doctor/appointments?date=${clinicDate}`;
  assert.equal((await request(clinicBoard, secretaryToken, null, "GET", 200)).clinicDateCancelled, false);
  const cancellation = { exceptionDate: clinicDate, reason: "The clinic day was cancelled." };
  const outcomes = await Promise.all([secretaryToken, token].map(async (accessToken) => {
    const response = await fetch(`${baseUrl}/doctor/unavailability`, { method: "POST", headers: {
      "Content-Type": "application/json", Authorization: `Bearer ${accessToken}`,
    }, body: JSON.stringify(cancellation) });
    return { status: response.status, body: await response.json() };
  }));
  assert.deepEqual(outcomes.map(outcome => outcome.status).sort(), [201, 409]);
  assert.equal(outcomes.find(outcome => outcome.status === 201).body.cancelledAppointments, 2);
  assert.equal(await prisma.scheduleException.count({ where: { doctorId, exceptionDate: clinicDay, type: "UNAVAILABLE" } }), 1);
  const cancelledBoard = await request(clinicBoard, secretaryToken, null, "GET", 200);
  assert.equal(cancelledBoard.clinicDateCancelled, true);
  const byId = new Map(cancelledBoard.appointments.map(visit => [visit.id, visit]));
  assert.deepEqual([booked, queued, serving, absent].map(visit => byId.get(visit.id).status), ["CANCELLED", "CANCELLED", "IN_CONSULTATION", "NO_SHOW"]);
  assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: waitingQueue.id } })).status, "CANCELLED");
  assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: servingQueue.id } })).status, "SERVING");
  assert.equal(await prisma.notification.count({ where: {
    appointmentId: { in: [booked.id, queued.id] }, type: "DOCTOR_CANCELLATION", channel: "IN_APP",
  } }), 2);
  const recall = await request(`/doctor/queues/${skippedQueue.id}/status`, secretaryToken, { status: "CALLED" }, "PATCH", 409);
  assert.equal(recall.message, "The clinic day was cancelled.");
  assert.deepEqual(await getDoctorAppointmentWindows(doctorId, clinicDate), []);
  assert.deepEqual(await getDoctorScheduleWindows(doctorId, clinicDate), []);

  // Reproduce changing today's window to By schedule, then reopening a prior closure.
  mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T09:00:00+08:00`) });
  await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
  await prisma.scheduleException.deleteMany({ where: { doctorId, exceptionDate: new Date(`${today}T00:00:00Z`) } });
  const joiner = await prisma.user.create({ data: {
    email: `clinic-joiner-${stamp}@eopd.test`, passwordHash, roleId: patientRole.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: { firstName: "Clinic", lastName: "Joiner", contactNumber: `084${stamp}`,
      addressLine: "Balayan", dateOfBirth: new Date("1990-01-01T00:00:00Z") } },
  } });
  userIds.push(joiner.id);
  const joinerToken = (await request("/auth/login", null, { email: joiner.email, password }, "POST", 200)).accessToken;
  const currentSecretaryToken = (await request("/auth/login", null, { email: secretary.email, password }, "POST", 200)).accessToken;
  const weekday = days[(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];
  const windowInput = { ...session(weekday, "08:00", "23:59", "APPOINTMENT"), patientBookingOpensAt: "00:00" };
  const currentWindow = (await request("/doctor/schedules", currentSecretaryToken, windowInput)).schedule;
  await request(`/doctor/schedules/${currentWindow.id}`, currentSecretaryToken,
    { ...windowInput, bookingMethod: "SCHEDULE" }, "PUT", 200);
  const openDay = await request(`/doctors/${doctorId}/availability?date=${today}`, joinerToken, null, "GET", 200);
  assert.equal(openDay.hasClinicSchedule, true);
  assert.equal(openDay.bookingStatus, "OPEN");
  const joinInput = { doctorId, appointmentDate: today, bookingPath: "SCHEDULE", otherConcern: "Follow-up visit" };
  const firstJoin = (await request("/patient/appointments", joinerToken, joinInput)).appointment;
  assert.equal(firstJoin.status, "IN_QUEUE");
  const firstEntry = await prisma.queue.findUniqueOrThrow({ where: { appointmentId: firstJoin.id } });
  await request("/doctor/appointment-cancellations", currentSecretaryToken,
    { scheduleId: currentWindow.id, appointmentDate: today, reason: "Clinic temporarily unavailable." }, "POST", 200);
  await request(`/doctor/schedules/${currentWindow.id}`, currentSecretaryToken, windowInput, "PUT", 200);
  await request(`/doctor/schedules/${currentWindow.id}`, currentSecretaryToken,
    { ...windowInput, bookingMethod: "SCHEDULE" }, "PUT", 200);
  const closedDay = await getDoctorAvailability(doctorId, today);
  assert.equal(closedDay.bookingStatus, "CLINIC_CLOSED", "Changing a method must preserve a clinic-date closure");
  await request("/patient/appointments", joinerToken, joinInput, "POST", 409);
  await prisma.queueSession.update({ where: { id: firstEntry.queueSessionId },
    data: { status: "CLOSED", closedById: secretary.id, closedAt: new Date() } });
  const closedDate = await prisma.scheduleException.findFirstOrThrow({ where: {
    doctorId, exceptionDate: new Date(`${today}T00:00:00Z`), type: "UNAVAILABLE",
  } });
  await request(`/doctor/unavailability/${closedDate.id}`, currentSecretaryToken, null, "DELETE", 200);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: firstEntry.queueSessionId } })).status, "OPEN");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: firstJoin.id } })).status, "CANCELLED");
  const nextJoin = (await request("/patient/appointments", joinerToken, joinInput)).appointment;
  assert.equal(nextJoin.status, "IN_QUEUE");
  const nextEntry = await prisma.queue.findUniqueOrThrow({ where: { appointmentId: nextJoin.id } });
  assert.equal(nextEntry.queueNumber, firstEntry.queueNumber + 1, "Reopening must preserve issued queue numbers");
  assert.equal((await getDoctorAvailability(doctorId, today)).bookingStatus, "OPEN");

  const closureData = { doctorId, exceptionDate: new Date(`${today}T00:00:00Z`), type: "UNAVAILABLE", reason: "Closure guard check.", createdById: secretary.id };
  const remainingClosure = await prisma.scheduleException.create({ data: closureData });
  const duplicateClosure = await prisma.scheduleException.create({ data: closureData });
  await prisma.queueSession.update({ where: { id: firstEntry.queueSessionId }, data: { status: "CLOSED" } });
  await request(`/doctor/unavailability/${duplicateClosure.id}`, currentSecretaryToken, null, "DELETE", 200);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: firstEntry.queueSessionId } })).status, "CLOSED", "Another full-day closure must keep the queue closed");
  await prisma.queueSession.update({ where: { id: firstEntry.queueSessionId }, data: { status: "PAUSED" } });
  await request(`/doctor/unavailability/${remainingClosure.id}`, currentSecretaryToken, null, "DELETE", 200);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: firstEntry.queueSessionId } })).status, "PAUSED", "Removing a closure must preserve a manually paused queue");
  const endedClosure = await prisma.scheduleException.create({ data: closureData });
  await prisma.queueSession.update({ where: { id: firstEntry.queueSessionId }, data: { status: "CLOSED" } });
  mock.timers.setTime(new Date(`${today}T23:59:00+08:00`).getTime());
  const closingSecretaryToken = (await request("/auth/login", null, { email: secretary.email, password }, "POST", 200)).accessToken;
  await request(`/doctor/unavailability/${endedClosure.id}`, closingSecretaryToken, null, "DELETE", 200);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: firstEntry.queueSessionId } })).status, "CLOSED", "Ended clinic hours must not reopen a queue");
  console.log("Weekly planner, method switching, clinic cancellation and confirmed reopening passed, including patient queue admission and preserved cancellation history.");
} finally {
  mock.timers.reset();
  if (server) await new Promise((resolve) => server.close(resolve));
  if (doctorId) {
    await prisma.queueSession.deleteMany({ where: { doctorId } });
    await prisma.appointment.deleteMany({ where: { doctorId } });
    await prisma.scheduleException.deleteMany({ where: { doctorId } });
    await prisma.doctorSchedule.deleteMany({ where: { doctorId } });
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: [...userIds].reverse() } } });
  await prisma.$disconnect();
}

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mock } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { patientRouter } from "../../src/routes/patientRoutes.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.equal(env.NODE_ENV, "test");
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false, "Never send SMS for fictional bookings.");
assert.match(new URL(env.DATABASE_URL).pathname, /(?:test|tests)$/);
assert.ok(["localhost", "127.0.0.1"].includes(new URL(env.DATABASE_URL).hostname));

const tag = crypto.randomUUID().slice(0, 8);
const today = getBusinessDateText();
// Keep same-day booking checks inside clinic hours, regardless of when this runs.
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T04:00:00Z`) });
const tomorrow = new Date(`${today}T00:00:00Z`);
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const appointmentDate = tomorrow.toISOString().slice(0, 10);
const weekdays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const app = express();
app.use(express.json());
app.use("/api/patient", patientRouter);
app.use(errorHandler);
let server;
let origin;
let checks = 0;

async function check(name, action) { await action(); checks++; console.log(`PASS ${name}`); }
async function createUser(code, index, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const user = await prisma.user.create({ data: {
    roleId: role.id, email: `rebooking-${tag}-${index}@example.invalid`,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
  }, include: { patient: true, doctor: true } });
  return { ...user, token: jwt.sign({ role: code, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET, { subject: user.id, expiresIn: "24h" }) };
}
async function request(user, route, body, method = "POST") {
  return fetch(`${origin}/api/patient${route}`, { method,
    headers: { Authorization: `Bearer ${user.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function expectResponse(response, status) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}
async function cancel(user, id) {
  const result = await expectResponse(await request(user, `/appointments/${id}/cancel`, { reason: "Fictional cancellation for rebooking" }, "PATCH"), 200);
  assert.equal(result.appointment.status, "CANCELLED");
}

try {
  await ensureSystemRoles();
  const doctor = await createUser("DOCTOR", 0, { doctor: { create: { firstName: "Rebooking", lastName: "Doctor", contactNumber: tag, licenseNumber: tag, specialization: "General" } } });
  const patients = [];
  for (let index = 1; index <= 6; index++) {
    patients.push(await createUser("PATIENT", index, { patient: { create: {
      firstName: "Fictional", lastName: `Patient${index}`, dateOfBirth: new Date("1990-01-01"),
      addressLine: "Fictional test address", contactNumber: `0999000000${index}`,
    } } }));
  }
  for (const [date, bookingMethod, startTime, endTime] of [[today, "SCHEDULE", "00:00", "23:59"], [appointmentDate, "APPOINTMENT", "09:00", "12:00"]]) {
    await prisma.doctorSchedule.create({ data: {
      doctorId: doctor.doctor.id, createdById: doctor.id,
      dayOfWeek: weekdays[new Date(date).getUTCDay()], bookingMethod, startTime, endTime,
      patientBookingOpensAt: "00:00", slotDurationMinutes: 30, maxPatients: 100,
      effectiveFrom: new Date(today),
    } });
  }
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const timedDetails = { doctorId: doctor.doctor.id, bookingPath: "APPOINTMENT", appointmentDate, startTime: "09:00", reasonForVisit: "Fictional scheduled consultation" };
  const clinicDetails = { doctorId: doctor.doctor.id, bookingPath: "SCHEDULE", appointmentDate: today, reasonForVisit: "Fictional clinic consultation" };
  let firstTimed;
  let currentTimed;
  let firstClinic;
  let currentClinic;

  await check("a patient can book and cancel an appointment time", async () => {
    firstTimed = (await expectResponse(await request(patients[0], "/appointments", timedDetails), 201)).appointment;
    await cancel(patients[0], firstTimed.id);
  });
  await check("the same patient can request the cancelled appointment time again", async () => {
    currentTimed = (await expectResponse(await request(patients[0], "/appointments", timedDetails), 201)).appointment;
    assert.notEqual(currentTimed.id, firstTimed.id);
    assert.equal(currentTimed.status, "CONFIRMED");
    const history = await prisma.appointment.findUniqueOrThrow({ where: { id: firstTimed.id } });
    assert.equal(history.status, "CANCELLED");
    assert.equal(history.cancellationReason, "Fictional cancellation for rebooking");
    assert.ok(history.cancelledAt);
  });
  await check("an active appointment still prevents duplicate or overlapping bookings", async () => {
    await expectResponse(await request(patients[0], "/appointments", timedDetails), 409);
    await expectResponse(await request(patients[1], "/appointments", timedDetails), 409);
    await assert.rejects(prisma.appointment.create({ data: {
      patientId: patients[0].patient.id, doctorId: doctor.doctor.id, appointmentDate: tomorrow,
      startTime: "09:00", endTime: "09:30", status: "PENDING", source: "ONLINE",
      bookingPath: "APPOINTMENT", bookedById: doctor.id,
    } }), (error) => error.code === "P2002", "the database must also reject active duplicates");
  });
  await check("repeated appointment cancellations retain every prior record", async () => {
    await cancel(patients[0], currentTimed.id);
    const replacement = (await expectResponse(await request(patients[0], "/appointments", timedDetails), 201)).appointment;
    assert.notEqual(replacement.id, currentTimed.id);
    const history = await prisma.appointment.findMany({ where: { patientId: patients[0].patient.id, doctorId: doctor.doctor.id, appointmentDate: tomorrow, startTime: "09:00" } });
    assert.equal(history.length, 3);
    assert.equal(history.filter((row) => row.status === "CANCELLED").length, 2);
  });
  await check("a same-day clinic cancellation also cancels its queue entry", async () => {
    firstClinic = (await expectResponse(await request(patients[1], "/appointments", clinicDetails), 201)).appointment;
    assert.ok(firstClinic.queue);
    await cancel(patients[1], firstClinic.id);
    const queue = await prisma.queue.findUniqueOrThrow({ where: { id: firstClinic.queue.id } });
    assert.equal(queue.status, "CANCELLED");
  });
  await check("rejoining a cancelled clinic visit creates a fresh queue number", async () => {
    currentClinic = (await expectResponse(await request(patients[1], "/appointments", clinicDetails), 201)).appointment;
    assert.notEqual(currentClinic.id, firstClinic.id);
    assert.notEqual(currentClinic.queue.id, firstClinic.queue.id);
    assert.equal(currentClinic.startTime, firstClinic.startTime);
    assert.ok(currentClinic.queue.queueNumber > firstClinic.queue.queueNumber);
    assert.equal(currentClinic.queue.status, "WAITING");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: firstClinic.id } })).status, "CANCELLED");
    assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: firstClinic.queue.id } })).status, "CANCELLED");
    await expectResponse(await request(patients[1], "/appointments", clinicDetails), 409);
  });
  await check("concurrent clinic rebooking attempts create only one new active visit", async () => {
    await cancel(patients[1], currentClinic.id);
    const responses = await Promise.all([request(patients[1], "/appointments", clinicDetails), request(patients[1], "/appointments", clinicDetails)]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
    const active = await prisma.appointment.findMany({ where: { patientId: patients[1].patient.id, doctorId: doctor.doctor.id, appointmentDate: new Date(today), status: "IN_QUEUE" }, include: { queue: true } });
    assert.equal(active.length, 1);
    assert.equal(active[0].queue.status, "WAITING");
  });
  await check("terminal records release their appointment time while preserving the patient's daily limit", async () => {
    for (const [index, status] of ["REJECTED", "EXPIRED", "NO_SHOW"].entries()) {
      const historicalPatient = patients[index + 2];
      const historical = await prisma.appointment.create({ data: {
        patientId: historicalPatient.patient.id, doctorId: doctor.doctor.id, appointmentDate: tomorrow,
        startTime: "10:00", endTime: "10:30", status, source: "ONLINE", bookedById: historicalPatient.id,
      } });
      if (status !== "REJECTED") {
        const blocked = await expectResponse(await request(historicalPatient, "/appointments", { ...timedDetails, startTime: "10:00" }), 409);
        assert.equal(blocked.details.code, "PATIENT_DAILY_VISIT_LIMIT");
      }
      const replacementPatient = status === "REJECTED" ? historicalPatient : patients[5];
      const replacement = (await expectResponse(await request(replacementPatient, "/appointments", { ...timedDetails, startTime: "10:00" }), 201)).appointment;
      assert.notEqual(replacement.id, historical.id);
      assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: historical.id } })).status, status);
      await cancel(replacementPatient, replacement.id);
    }
  });
  await check("completed consultations continue to block duplicate bookings", async () => {
    await prisma.appointment.create({ data: {
      patientId: patients[2].patient.id, doctorId: doctor.doctor.id, appointmentDate: tomorrow,
      startTime: "11:00", endTime: "11:30", status: "COMPLETED", source: "ONLINE", bookedById: patients[2].id,
    } });
    await expectResponse(await request(patients[2], "/appointments", { ...timedDetails, startTime: "11:00" }), 409);
  });
  await check("same-day queue registration remains available at 23:45 before a 23:59 close", async () => {
    mock.timers.setTime(new Date(`${today}T23:45:00+08:00`).getTime());
    const late = (await expectResponse(await request(patients[3], "/appointments", clinicDetails), 201)).appointment;
    assert.equal(late.startTime, "23:30");
    assert.equal(late.endTime, "23:59");
    assert.equal(late.queue.status, "WAITING");
    await cancel(patients[3], late.id);
  });
  await check("queue registration stops at the configured 23:59 closing time", async () => {
    mock.timers.setTime(new Date(`${today}T23:59:00+08:00`).getTime());
    await expectResponse(await request(patients[3], "/appointments", clinicDetails), 409);
  });
  console.log(`${checks} appointment rebooking checks passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}

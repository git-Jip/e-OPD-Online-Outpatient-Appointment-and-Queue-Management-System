import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env, philSmsEnv } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { dispatchPendingSms } from "../../src/services/smsService.js";

assert.equal(env.NODE_ENV, "test");
assert.equal(philSmsEnv.isConfigured, false, "This fixture must never contact the real SMS provider");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-03T09:00:00+08:00") });
const tag = randomUUID().slice(0, 8);
const day = new Date("2026-11-03");
let server, origin, sequence = 0;
const phone = () => `0${9170000000 + sequence++}`;
async function user(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `queue-sms-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile },
    include: { doctor: true, doctorSecretary: true, opdStaff: true, patient: true, role: true } });
}
async function request(account, queueId, noticeType = "TURN") {
  const token = jwt.sign({ role: account.role.code, sessionVersion: getSessionVersion(account.passwordHash) },
    env.JWT_SECRET, { subject: account.id, expiresIn: "24h" });
  const response = await fetch(`${origin}/api/doctor/queues/${queueId}/notify`, { method: "POST", headers: {
    "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ noticeType }) });
  return { status: response.status, body: await response.json() };
}
try {
  await ensureSystemRoles();
  const doctors = [], secretaries = [];
  for (const label of ["One", "Two"]) {
    const doctor = await user("DOCTOR", label, { doctor: { create: { firstName: "Fictional", lastName: label,
      contactNumber: phone(), licenseNumber: `SMS-${tag}-${label}`, specialization: "General Medicine", roomNumber: "101" } } });
    doctors.push(doctor);
    secretaries.push(await user("DOCTOR_SECRETARY", `Secretary-${label}`, { doctorSecretary: { create: {
      firstName: "Test", lastName: label, contactNumber: phone(), employeeNumber: `SEC-${tag}-${label}`, assignedDoctorId: doctor.doctor.id } } }));
  }
  const staff = await user("OPD_STAFF", "Staff", { opdStaff: { create: { firstName: "Test", lastName: "Staff",
    contactNumber: phone(), employeeNumber: `STAFF-${tag}`, position: "OPD Staff" } } });
  const session = await prisma.queueSession.create({ data: { doctorId: doctors[0].doctor.id, queueDate: day,
    openedById: secretaries[0].id, lastIssuedNumber: 4 } });
  const visits = [], patients = [];
  for (const [index, label] of ["Regular", "Booked", "Invalid", "ProviderFailure"].entries()) {
    const patient = await user("PATIENT", label, { patient: { create: { firstName: "Fictional", lastName: label,
      contactNumber: label === "Invalid" ? "1234" : phone(), dateOfBirth: new Date("1990-01-01"), addressLine: "Test address" } } });
    patients.push(patient);
    visits.push(await prisma.appointment.create({ data: { patientId: patient.patient.id, doctorId: doctors[0].doctor.id,
      appointmentDate: day, startTime: `${String(8 + index).padStart(2, "0")}:00`, endTime: "23:59", status: "IN_QUEUE", source: "WALK_IN",
      bookingPath: label === "Booked" ? "APPOINTMENT" : "SCHEDULE", bookedById: secretaries[0].id,
      queue: { create: { patientId: patient.patient.id, queueSessionId: session.id, queueNumber: index + 1,
        createdById: secretaries[0].id, status: "WAITING" } } }, include: { queue: true } }));
  }
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const [first, booked, invalid, rejected] = visits;
  const smsFor = visit => prisma.notification.findUniqueOrThrow({ where: { deduplicationKey: `sms:queue-turn:${visit.queue.id}` } });
  for (const actor of [doctors[0], staff, patients[0]]) assert.equal((await request(actor, first.queue.id)).status, 403);
  assert.equal((await request(secretaries[1], first.queue.id)).status, 404);
  assert.equal(await prisma.notification.count(), 0);
  console.log("PASS only the assigned secretary can request a patient SMS");

  // Both requests may arrive before either response. The unique outbox key
  // must produce one event and one audit entry, without moving the queue.
  const responses = await Promise.all([request(secretaries[0], first.queue.id), request(secretaries[0], first.queue.id)]);
  for (const response of responses) {
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.queue.smsStatus, "PENDING");
    assert.match(response.body.message, /^SMS (already )?queued for queue #1\.$/);
  }
  assert.equal(responses.filter(response => response.body.queue.smsAlreadyRequested).length, 1);
  const sms = await smsFor(first);
  assert.equal(sms.channel, "SMS"); assert.equal(sms.recipient, `63${patients[0].patient.contactNumber.slice(1)}`);
  assert.match(sms.message, /Queue #1.*Fictional One, MD.*room 101/);
  assert.equal(await prisma.notification.count({ where: { queueEntryId: first.queue.id } }), 1);
  assert.equal(await prisma.auditTrail.count({ where: { action: "QUEUE_TURN_NOTICE_SENT", entityId: first.queue.id } }), 1);
  assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: first.queue.id } })).status, "WAITING");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: first.id } })).status, "IN_QUEUE");
  console.log("PASS concurrent requests create one SMS, no in-app alert, and leave the visit unchanged");

  const providerConfig = { isConfigured: true, apiToken: "fixture-token", senderId: "EOPD",
    apiBaseUrl: "https://provider.invalid/api/v3", requestTimeoutMs: 1000 };
  let sends = 0;
  const deliver = async (notification, fail = false) => dispatchPendingSms({ notificationIds: [notification.id], config: providerConfig,
    fetchImpl: async (_url, options) => {
      sends++; assert.equal(JSON.parse(options.body).recipient, notification.recipient);
      return { ok: !fail, status: fail ? 500 : 200,
        json: async () => fail ? { status: "error", message: "Provider unavailable" } : { status: "success", data: { uid: "fixture-sms-id" } } };
    } });
  assert.equal((await deliver(sms)).sent, 1);
  assert.equal((await request(secretaries[0], first.queue.id)).body.queue.smsStatus, "SENT");
  assert.match((await request(secretaries[0], first.queue.id)).body.message, /accepted by the SMS provider/);
  assert.equal((await deliver(sms)).claimed, 0); assert.equal(sends, 1);
  await prisma.notification.update({ where: { id: sms.id }, data: { status: "PROCESSING" } });
  assert.match((await request(secretaries[0], first.queue.id)).body.message, /is being sent/);
  await prisma.notification.update({ where: { id: sms.id }, data: { status: "SENT" } });

  assert.equal((await request(secretaries[0], booked.queue.id)).status, 200);
  assert.match((await smsFor(booked)).message, /ready for your appointment.*room 101/);
  assert.doesNotMatch((await smsFor(booked)).message, /Queue|#2/);
  const invalidResponse = await request(secretaries[0], invalid.queue.id);
  assert.equal(invalidResponse.status, 422); assert.equal(invalidResponse.body.queue.smsStatus, "FAILED");
  assert.match(invalidResponse.body.message, /contact number/);
  assert.match((await smsFor(invalid)).failureReason, /valid Philippine mobile/);
  assert.equal((await request(secretaries[0], invalid.queue.id)).status, 422);

  assert.equal((await request(secretaries[0], rejected.queue.id)).status, 200);
  assert.equal((await deliver(await smsFor(rejected), true)).failed, 1);
  assert.equal((await request(secretaries[0], rejected.queue.id)).status, 422);
  assert.equal((await smsFor(rejected)).status, "FAILED");
  assert.equal(await prisma.notification.count({ where: { channel: "IN_APP" } }), 0);
  console.log("PASS provider acceptance, no duplicate delivery, private appointment wording, invalid numbers and recorded provider failures");

  mock.timers.tick(61000);
  for (const status of ["COMPLETED", "CANCELLED", "SERVING"]) {
    await prisma.queue.update({ where: { id: booked.queue.id }, data: { status } });
    assert.equal((await request(secretaries[0], booked.queue.id)).status, 409);
  }
  await prisma.queue.update({ where: { id: booked.queue.id }, data: { status: "WAITING" } });
  await prisma.queueSession.update({ where: { id: session.id }, data: { status: "CLOSED" } });
  assert.equal((await request(secretaries[0], booked.queue.id)).status, 409);
  for (const queueDate of [new Date("2026-11-02"), new Date("2026-11-04")]) {
    await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN", queueDate } });
    assert.equal((await request(secretaries[0], booked.queue.id)).status, 409);
  }
  assert.equal(await prisma.notification.count(), 4);
  console.log("PASS closed, historical, future and ineligible queue entries cannot request additional SMS");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect(); mock.timers.reset();
}

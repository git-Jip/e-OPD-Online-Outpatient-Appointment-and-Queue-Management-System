import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-03T12:00:00+08:00") });
const day = new Date("2026-11-03");
const tag = randomUUID().slice(0, 8);
let server, origin;
let contactSequence = 0;
const contact = () => String(99000000000 + contactSequence++);
async function user(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `offline-finish-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile },
    include: { doctor: true, doctorSecretary: true, opdStaff: true, patient: true, role: true } });
}
async function request(account, path, body, method = "POST") {
  const token = jwt.sign({ role: account.role.code, sessionVersion: getSessionVersion(account.passwordHash) },
    env.JWT_SECRET, { subject: account.id, expiresIn: "24h" });
  const response = await fetch(`${origin}/api${path}`, { method, headers: {
    "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function prepare(account) {
  const response = await request(account, "/pwa/bootstrap", { deviceId: randomUUID() });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}
function action(prepared, visit, data = {}, extra = {}) {
  return { id: randomUUID(), method: "POST", url: `/doctor/appointments/${visit.id}/offline-completion`, data,
    baseVersion: prepared.snapshot.versions[`appointment:${visit.id}`], createdAt: new Date().toISOString(), ...extra };
}
async function replay(account, prepared, saved) {
  const response = await request(account, "/pwa/actions", { grantToken: prepared.grant.token, action: saved });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}
try {
  await ensureSystemRoles();
  const doctors = [];
  for (const label of ["One", "Two"]) {
    const doctor = await user("DOCTOR", label, { doctor: { create: { firstName: "Fictional", lastName: label,
      contactNumber: contact(), licenseNumber: `PRC-${tag}-${label}`, specialization: "General Medicine", roomNumber: "101" } } });
    for (const code of ["OPD_SCHEDULE_CONSULTATION", "OPD_CONSULTATION"]) await prisma.doctorServicePriceRule.create({ data: {
      doctorId: doctor.doctor.id, code, name: code, amount: 200, createdById: doctor.id, updatedById: doctor.id } });
    doctors.push(doctor);
  }
  const owner = doctors[0];
  const secretary = await user("DOCTOR_SECRETARY", "Secretary", { doctorSecretary: { create: { firstName: "Test", lastName: "Secretary",
    contactNumber: "09991234568", employeeNumber: `SEC-${tag}`, assignedDoctorId: owner.doctor.id } } });
  const staff = await user("OPD_STAFF", "Staff", { opdStaff: { create: { firstName: "Test", lastName: "Staff",
    contactNumber: "09991234569", employeeNumber: `STAFF-${tag}`, position: "OPD Staff" } } });
  const session = await prisma.queueSession.create({ data: { doctorId: owner.doctor.id, queueDate: day,
    openedById: owner.id, regularCallsSincePriority: 1, lastIssuedNumber: 3 } });
  async function visit(label, number, startTime, bookingPath = "SCHEDULE", options = {}) {
    const patient = await user("PATIENT", label, { patient: { create: { firstName: "Fictional", lastName: label,
      contactNumber: contact(), dateOfBirth: new Date("1990-01-01"), addressLine: "Test address" } } });
    return prisma.appointment.create({ data: { patientId: patient.patient.id, doctorId: owner.doctor.id,
      appointmentDate: day, startTime, endTime: "23:59", bookingPath, source: "WALK_IN", bookedById: owner.id,
      status: "IN_QUEUE", ...options,
      queue: { create: { patientId: patient.patient.id, queueSessionId: session.id, queueNumber: number,
        createdById: owner.id, status: "WAITING" } } }, include: { queue: true } });
  }
  const first = await visit("First", 1, "08:00");
  const priority = await visit("Priority", 3, "08:30");
  const booked = await visit("Booked", 2, "09:00", "APPOINTMENT", { diagnosis: "Existing diagnosis" });
  await prisma.priorityRequest.create({ data: { patientId: priority.patientId, appointmentId: priority.id,
    queueEntryId: priority.queue.id, category: "SENIOR_CITIZEN", status: "APPROVED", verifiedById: secretary.id, verifiedAt: new Date() } });
  await prisma.queueSession.update({ where: { id: session.id }, data: { scheduleQueueOrder: [first.queue.id, priority.queue.id] } });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const prepared = await prepare(owner);
  assert.equal((await request(owner, `/doctor/appointments/${first.id}/offline-completion`, {})).status, 404);
  assert.equal((await request(owner, `/doctor/appointments/${first.id}/diagnosis`, {
    diagnosis: "Test diagnosis", finishConsultation: true, offlineCompletion: true }, "PATCH")).status, 409);
  for (const [target, data] of [[priority, {}], [booked, {}], [first, { diagnosis: "ab" }]]) {
    assert.equal((await replay(owner, prepared, action(prepared, target, data))).status, "conflict");
  }
  for (const status of ["PAUSED", "CLOSED"]) {
    await prisma.queueSession.update({ where: { id: session.id }, data: { status } });
    assert.equal((await replay(owner, prepared, action(prepared, first))).status, "conflict");
  }
  await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN" } });
  assert.equal(await prisma.paymentRecord.count(), 0);
  assert.equal(await prisma.appointment.count({ where: { status: "COMPLETED" } }), 0);
  console.log("PASS ordinary routes, out-of-order saves, invalid diagnoses, paused/closed queues remain protected");

  mock.timers.tick(61000);
  for (const account of [secretary, staff, doctors[1]]) {
    const otherPrepared = await prepare(account);
    const response = await request(account, "/pwa/actions", { grantToken: otherPrepared.grant.token,
      action: action(prepared, first) });
    assert.equal(response.status, 403, JSON.stringify(response.body));
  }
  const changed = await visit("Changed", 4, "10:00");
  const captured = await prepare(owner);
  await prisma.appointment.update({ where: { id: changed.id }, data: { reasonForVisit: "Changed elsewhere" } });
  assert.equal((await replay(owner, captured, action(captured, changed))).status, "conflict");
  console.log("PASS role, doctor ownership, and stale-record safeguards");

  mock.timers.tick(61000);
  const firstAction = action(prepared, first, { diagnosis: "  Viral respiratory infection  " });
  const firstReceipt = await replay(owner, prepared, firstAction);
  assert.equal(firstReceipt.status, "applied", JSON.stringify(firstReceipt));
  assert.deepEqual(await replay(owner, prepared, firstAction), firstReceipt);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).regularCallsSincePriority, 2);
  const secondAction = action(prepared, priority, {}, { dependsOn: [firstAction.id] });
  const secondReceipt = await replay(owner, prepared, secondAction);
  assert.equal(secondReceipt.status, "applied", JSON.stringify(secondReceipt));
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).regularCallsSincePriority, 0);
  const thirdAction = action(prepared, booked, {}, { dependsOn: [secondAction.id] });
  const thirdReceipt = await replay(owner, prepared, thirdAction);
  assert.equal(thirdReceipt.status, "applied", JSON.stringify(thirdReceipt));
  assert.deepEqual(await replay(owner, prepared, thirdAction), thirdReceipt);
  for (const [original, diagnosis] of [[first, "Viral respiratory infection"], [priority, null], [booked, "Existing diagnosis"]]) {
    const saved = await prisma.appointment.findUniqueOrThrow({ where: { id: original.id }, include: { queue: true, patient: true } });
    assert.equal(saved.status, "COMPLETED"); assert.equal(saved.queue.status, "COMPLETED");
    assert.equal(saved.diagnosis, diagnosis);
    assert.ok(saved.queue.serviceStartedAt); assert.ok(saved.queue.completedAt);
    assert.equal(saved.patient.isExistingHospitalPatient, true);
    assert.equal(saved.patient.lastHospitalVisitDate.toISOString().slice(0, 10), "2026-11-03");
    assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: original.id } }), 1);
    assert.equal(await prisma.notification.count({ where: { appointmentId: original.id, type: "QUEUE_UPDATE" } }), 1,
      "Offline completion must not send retrospective call or serving notices");
  }
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).currentlyServingNumber, null);
  console.log("PASS sequential replay, priority rotation, diagnosis preservation, billing/history, notifications and duplicate receipts");

  mock.timers.tick(61000);
  await prisma.appointment.update({ where: { id: changed.id }, data: { status: "IN_CONSULTATION" } });
  await prisma.queue.update({ where: { id: changed.queue.id }, data: { status: "SERVING", serviceStartedAt: new Date() } });
  await prisma.queueSession.update({ where: { id: session.id }, data: { status: "PAUSED", currentlyServingNumber: 4 } });
  const servingPrepared = await prepare(owner);
  assert.equal((await replay(owner, servingPrepared, action(servingPrepared, changed))).status, "applied");
  console.log("PASS an existing serving consultation can finish while the session is paused");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}

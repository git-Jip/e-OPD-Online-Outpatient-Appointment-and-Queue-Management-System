import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  listSecretaryPriorityRequests,
  verifySecretaryPriorityRequest,
} from "../../src/services/doctorModuleService.js";

// Run only through run-disposable-integration-test.js. Never use the app DB.
const database = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, "test");
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.match(database.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false);

const today = "2098-04-14";
const yesterday = "2098-04-13";
const tomorrow = "2098-04-15";
const stamp = randomUUID().slice(0, 8);
const userIds = [];
const doctorIds = [];
const appointmentIds = [];
const queueIds = [];
const requestIds = [];
const sessions = new Map();
let secretary;
let outsider;
let doctor;
let patient;
let patientUser;
let sequence = 0;
let checks = 0;
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T04:00:00Z`) });

const check = async (name, action) => {
  await action();
  checks++;
  console.log(`PASS ${name}`);
};
const rejectsStatus = (action, status) => assert.rejects(action, error => error.statusCode === status);
const savedRequest = id => prisma.priorityRequest.findUniqueOrThrow({ where: { id } });
const notices = id => prisma.notification.findMany({ where: { appointmentId: id } });
const audits = id => prisma.auditTrail.findMany({ where: { entityId: id, action: "PRIORITY_REQUEST_VERIFIED" } });

async function createUser(roleId, label, nested) {
  const user = await prisma.user.create({ data: {
    roleId, email: `priority-review-${label}-${stamp}@example.invalid`,
    termsAcceptedAt: new Date(), termsVersion: "1.0", ...nested,
  }, include: { doctor: true, patient: true } });
  userIds.push(user.id);
  if (user.doctor) doctorIds.push(user.doctor.id);
  return user;
}

async function claim({ date = today, bookingPath = "APPOINTMENT", status = "CONFIRMED", queueStatus = null,
  claimStatus = "PENDING", owner = doctor, document = false } = {}) {
  sequence++;
  const appointment = await prisma.appointment.create({ data: {
    doctorId: owner.id, patientId: patient.id, bookedById: patientUser.id,
    appointmentDate: new Date(`${date}T00:00:00Z`),
    startTime: `${String(8 + Math.floor(sequence / 60)).padStart(2, "0")}:${String(sequence % 60).padStart(2, "0")}`,
    endTime: "17:00", source: "ONLINE", bookingPath, status,
  } });
  appointmentIds.push(appointment.id);
  let queue = null;
  if (queueStatus) {
    const key = `${owner.id}:${date}`;
    if (!sessions.has(key)) sessions.set(key, await prisma.queueSession.create({ data: {
      doctorId: owner.id, queueDate: new Date(`${date}T00:00:00Z`), openedById: secretary.id,
    } }));
    queue = await prisma.queue.create({ data: {
      queueSessionId: sessions.get(key).id, appointmentId: appointment.id, patientId: patient.id,
      queueNumber: sequence, status: queueStatus, createdById: secretary.id,
    } });
    queueIds.push(queue.id);
  }
  const request = await prisma.priorityRequest.create({ data: {
    appointmentId: appointment.id, queueEntryId: queue?.id, patientId: patient.id,
    category: "PERSON_WITH_DISABILITY", status: claimStatus,
    ...(document ? { documentFileName: "fictional-pwd-id.pdf", documentMimeType: "application/pdf", documentFileSize: 123,
      documentStoragePath: "fictional-priority-document-never-read" } : {}),
  } });
  requestIds.push(request.id);
  return { appointment, queue, request };
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany({ where: { code: { in: ["DOCTOR", "DOCTOR_SECRETARY", "PATIENT"] } } })).map(role => [role.code, role.id]));
  const doctorUser = await createUser(roles.DOCTOR, "doctor", { doctor: { create: {
    firstName: "Priority", lastName: "Doctor", contactNumber: "09170000001", licenseNumber: `PRIORITY-${stamp}`, specialization: "General Medicine",
  } } });
  doctor = doctorUser.doctor;
  const foreignDoctor = await createUser(roles.DOCTOR, "foreign-doctor", { doctor: { create: {
    firstName: "Other", lastName: "Doctor", contactNumber: "09170000002", licenseNumber: `OTHER-PRIORITY-${stamp}`, specialization: "General Medicine",
  } } });
  secretary = await createUser(roles.DOCTOR_SECRETARY, "secretary", { doctorSecretary: { create: {
    assignedDoctorId: doctor.id, firstName: "Priority", lastName: "Secretary", contactNumber: "09170000003", employeeNumber: `PRIORITY-${stamp}`,
  } } });
  outsider = await createUser(roles.DOCTOR_SECRETARY, "foreign-secretary", { doctorSecretary: { create: {
    assignedDoctorId: foreignDoctor.doctor.id, firstName: "Other", lastName: "Secretary", contactNumber: "09170000004", employeeNumber: `OTHER-PRIORITY-${stamp}`,
  } } });
  patientUser = await createUser(roles.PATIENT, "patient", { patient: { create: {
    firstName: "Fictional", lastName: "Patient", contactNumber: "09170000005", addressLine: "Test fixture address", dateOfBirth: new Date("1990-01-01"),
  } } });
  patient = patientUser.patient;

  const direct = await claim({ document: true });
  const checkedIn = await claim({ status: "CHECKED_IN" });
  const legacyWaiting = await claim({ status: "IN_QUEUE", queueStatus: "WAITING" });
  const legacyCalled = await claim({ status: "IN_QUEUE", queueStatus: "CALLED" });
  const scheduleWaiting = await claim({ bookingPath: "SCHEDULE", status: "IN_QUEUE", queueStatus: "WAITING" });
  const scheduleCalled = await claim({ bookingPath: "SCHEDULE", status: "IN_QUEUE", queueStatus: "CALLED" });
  const blocked = [];
  for (const status of ["PENDING", "IN_CONSULTATION", "COMPLETED", "CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW"]) {
    blocked.push(await claim({ status, queueStatus: status === "IN_CONSULTATION" ? "SERVING" : null }));
  }
  blocked.push(await claim({ status: "IN_QUEUE" }));
  blocked.push(await claim({ status: "CANCELLED", queueStatus: "WAITING" }));
  blocked.push(await claim({ bookingPath: "SCHEDULE", status: "CONFIRMED" }));
  blocked.push(await claim({ bookingPath: "SCHEDULE", status: "IN_CONSULTATION", queueStatus: "SERVING" }));
  blocked.push(await claim({ bookingPath: "SCHEDULE", status: "COMPLETED", queueStatus: "COMPLETED" }));
  const past = await claim({ date: yesterday });
  const future = await claim({ date: tomorrow });
  const pastQueue = await claim({ date: yesterday, bookingPath: "SCHEDULE", status: "IN_QUEUE", queueStatus: "WAITING" });
  const futureQueue = await claim({ date: tomorrow, bookingPath: "SCHEDULE", status: "IN_QUEUE", queueStatus: "WAITING" });
  const foreign = await claim({ owner: foreignDoctor.doctor });

  await check("today's direct appointments and clinic queues share one assigned-doctor worklist", async () => {
    const rows = await listSecretaryPriorityRequests(secretary.id, {});
    for (const fixture of [direct, checkedIn, legacyWaiting, legacyCalled, scheduleWaiting, scheduleCalled]) {
      const row = rows.find(item => item.id === fixture.request.id);
      assert.ok(row, `Today's ${fixture.appointment.bookingPath} claim must be listed.`);
      assert.equal(row.canReview, true);
      assert.equal(row.appointment.id, fixture.appointment.id);
      assert.equal(row.appointment.appointmentDate, today);
      assert.equal(row.appointment.bookingPath, fixture.appointment.bookingPath);
      assert.equal(row.appointment.startTime, fixture.appointment.startTime);
      assert.equal(row.appointment.endTime, fixture.appointment.endTime);
      assert.equal(row.queue?.id ?? null, fixture.queue?.id ?? null);
    }
    const row = rows.find(item => item.id === direct.request.id);
    assert.deepEqual(row.document, { fileName: "fictional-pwd-id.pdf", mimeType: "application/pdf", fileSize: 123 });
    assert.equal("documentStoragePath" in row, false);
    assert.equal("documentStoragePath" in row.document, false);
    for (const fixture of [past, future, pastQueue, futureQueue, foreign]) assert.ok(!rows.some(item => item.id === fixture.request.id));
    for (const fixture of blocked) assert.ok(!rows.find(item => item.id === fixture.request.id)?.canReview);
    for (const date of [yesterday, tomorrow]) {
      const requestedDate = await listSecretaryPriorityRequests(secretary.id, { date });
      assert.deepEqual(requestedDate.map(item => item.id), rows.map(item => item.id), "A legacy date query cannot expose a historical or future worklist.");
    }
    const otherRows = await listSecretaryPriorityRequests(outsider.id, {});
    assert.ok(otherRows.some(item => item.id === foreign.request.id));
    assert.ok(!otherRows.some(item => item.id === direct.request.id));
    await rejectsStatus(verifySecretaryPriorityRequest(outsider.id, direct.request.id, { status: "APPROVED" }), 404);
  });

  await check("a confirmed appointment can be approved without creating or assigning a queue", async () => {
    const before = await prisma.appointment.findUniqueOrThrow({ where: { id: direct.appointment.id } });
    const approved = await verifySecretaryPriorityRequest(secretary.id, direct.request.id, { status: "APPROVED", verificationNote: "  Physical PWD ID checked  " });
    assert.equal(approved.status, "APPROVED");
    const saved = await savedRequest(direct.request.id);
    assert.equal(saved.verificationNote, "Physical PWD ID checked");
    assert.equal(saved.verifiedById, secretary.id);
    assert.ok(saved.verifiedAt);
    assert.equal(saved.queueEntryId, null);
    assert.deepEqual(await prisma.appointment.findUniqueOrThrow({ where: { id: direct.appointment.id } }), before);
    assert.equal(await prisma.queue.count({ where: { appointmentId: direct.appointment.id } }), 0);
    const messages = await notices(direct.appointment.id);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].title, "Priority approved");
    assert.equal(messages[0].queueEntryId, null);
    assert.doesNotMatch(messages[0].message, /ahead|third|front of|queue number|reorder/i, "Appointment priority verification cannot promise a changed queue order.");
    assert.equal((await audits(direct.request.id)).length, 1);
    const rows = await listSecretaryPriorityRequests(secretary.id, { status: "APPROVED" });
    assert.equal(rows.find(item => item.id === direct.request.id).canReview, false);
    assert.ok((await listSecretaryPriorityRequests(secretary.id, { status: "PENDING" })).every(item => item.status === "PENDING"));
    await rejectsStatus(verifySecretaryPriorityRequest(secretary.id, direct.request.id, { status: "REJECTED" }), 409);
    assert.equal((await notices(direct.appointment.id)).length, 1);
  });

  await check("checked-in, legacy queued appointments and today's clinic queue claims remain reviewable", async () => {
    for (const fixture of [checkedIn, legacyWaiting, legacyCalled, scheduleWaiting, scheduleCalled]) {
      const queueBefore = fixture.queue ? await prisma.queue.findUniqueOrThrow({ where: { id: fixture.queue.id } }) : null;
      await verifySecretaryPriorityRequest(secretary.id, fixture.request.id, { status: "APPROVED" });
      assert.equal((await savedRequest(fixture.request.id)).status, "APPROVED");
      assert.equal((await notices(fixture.appointment.id)).length, 1);
      if (fixture.queue) assert.deepEqual(await prisma.queue.findUniqueOrThrow({ where: { id: fixture.queue.id } }), queueBefore, "Priority must use the claim status rather than rewriting the queue entry.");
    }
    const scheduleMessage = (await notices(scheduleWaiting.appointment.id))[0].message;
    assert.doesNotMatch(scheduleMessage, /ahead of regular|front of the line/i, "Clinic priority uses every-third interleaving, never an unconditional front-of-line promise.");
  });

  await check("non-active, serving and other-date visits cannot be reviewed or create side effects", async () => {
    for (const fixture of [...blocked, past, future, pastQueue, futureQueue]) {
      await rejectsStatus(verifySecretaryPriorityRequest(secretary.id, fixture.request.id, { status: "APPROVED" }), 409);
      assert.equal((await savedRequest(fixture.request.id)).status, "PENDING");
      assert.equal((await notices(fixture.appointment.id)).length, 0);
      assert.equal((await audits(fixture.request.id)).length, 0);
    }
  });

  await check("rejection records its note once and competing decisions have exactly one winner", async () => {
    const rejected = await claim();
    await verifySecretaryPriorityRequest(secretary.id, rejected.request.id, { status: "REJECTED", verificationNote: "  Unable to verify at the clinic  " });
    assert.equal((await savedRequest(rejected.request.id)).verificationNote, "Unable to verify at the clinic");
    assert.equal((await notices(rejected.appointment.id))[0].title, "Priority not approved");
    assert.match((await notices(rejected.appointment.id))[0].message, /Unable to verify at the clinic/);
    const raced = await claim();
    const outcomes = await Promise.allSettled([
      verifySecretaryPriorityRequest(secretary.id, raced.request.id, { status: "APPROVED", verificationNote: "Approved decision" }),
      verifySecretaryPriorityRequest(secretary.id, raced.request.id, { status: "REJECTED", verificationNote: "Rejected decision" }),
    ]);
    assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1);
    assert.equal(outcomes.find(item => item.status === "rejected").reason.statusCode, 409);
    const saved = await savedRequest(raced.request.id);
    assert.ok(["APPROVED", "REJECTED"].includes(saved.status));
    assert.equal(saved.verificationNote, saved.status === "APPROVED" ? "Approved decision" : "Rejected decision");
    assert.equal((await notices(raced.appointment.id)).length, 1);
    assert.equal((await audits(raced.request.id)).length, 1);
  });

  await check("notification failure rolls back the priority decision and audit", async () => {
    const fixture = await claim();
    const original = prisma.$transaction;
    prisma.$transaction = function (operation, options) {
      return original.call(prisma, transaction => operation(new Proxy(transaction, {
        get(target, property) {
          if (property === "notification") return { create: async () => { throw new Error("Fictional notification failure"); } };
          return Reflect.get(target, property);
        },
      })), options);
    };
    try {
      await assert.rejects(verifySecretaryPriorityRequest(secretary.id, fixture.request.id, { status: "APPROVED" }), /Fictional notification failure/);
    } finally {
      prisma.$transaction = original;
    }
    const saved = await savedRequest(fixture.request.id);
    assert.equal(saved.status, "PENDING");
    assert.equal(saved.verifiedById, null);
    assert.equal(saved.verifiedAt, null);
    assert.equal((await audits(fixture.request.id)).length, 0);
    assert.equal((await notices(fixture.appointment.id)).length, 0);
  });

  await check("the hospital midnight boundary changes the worklist and closes yesterday's claims", async () => {
    const fixture = await claim();
    mock.timers.setTime(new Date(`${today}T16:00:00Z`).getTime());
    const rows = await listSecretaryPriorityRequests(secretary.id, {});
    assert.ok(rows.some(item => item.id === future.request.id));
    assert.ok(!rows.some(item => item.id === fixture.request.id));
    await rejectsStatus(verifySecretaryPriorityRequest(secretary.id, fixture.request.id, { status: "APPROVED" }), 409);
  });
  console.log(`${checks} secretary priority review integration checks passed.`);
} finally {
  mock.timers.reset();
  if (appointmentIds.length) await prisma.notification.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
  if (requestIds.length) await prisma.priorityRequest.deleteMany({ where: { id: { in: requestIds } } });
  if (queueIds.length) await prisma.queue.deleteMany({ where: { id: { in: queueIds } } });
  if (appointmentIds.length) await prisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
  if (doctorIds.length) await prisma.queueSession.deleteMany({ where: { doctorId: { in: doctorIds } } });
  if (userIds.length) {
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
}

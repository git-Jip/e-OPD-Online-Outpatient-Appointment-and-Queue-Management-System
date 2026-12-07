import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { checkStaffNotifications } from "../../src/services/staffNotificationService.js";
import { listUserNotifications } from "../../src/services/notificationService.js";
import {
  createPatientMedicalRequest,
  listPatientMedicalRequestVisits,
  releaseDoctorMedicalRequest,
  processMedicalRequestPayment,
} from "../../src/services/medicalRequestService.js";

assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-30T16:00:00+08:00") });
const tag = randomUUID().slice(0, 8);
let server;
let baseUrl;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };

async function createUser(code, name) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = code === "DOCTOR"
    ? { doctor: { create: {
      firstName: "Visit", lastName: name, contactNumber: `DOC-${tag}-${name}`,
      licenseNumber: `${tag}-${name}`, specialization: "Internal Medicine", roomNumber: "101",
    } } }
    : { patient: { create: {
      firstName: "Visit", lastName: name, contactNumber: `PAT-${tag}-${name}`,
      addressLine: "Balayan", dateOfBirth: new Date("1990-01-01"),
    } } };
  return prisma.user.create({ data: {
    email: `request-visits-${tag}-${name}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
  }, include: { doctor: true, patient: true } });
}

function headersFor(user) {
  const token = jwt.sign({ role: "PATIENT", sessionVersion: getSessionVersion(null) }, env.JWT_SECRET,
    { subject: user.id, expiresIn: "1h" });
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function request(path, headers, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: body ? "POST" : "GET", headers, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}

async function visit(patient, doctor, bookingPath, date, time, extra = {}) {
  return prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id,
    appointmentDate: new Date(`${date}T00:00:00.000Z`), startTime: time, endTime: "23:59",
    bookingPath, source: "ONLINE", status: "COMPLETED", completedAt: new Date(),
    bookedById: patient.id, ...extra,
  } });
}

async function createSecretary(name, doctor, profile = {}, user = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } });
  return prisma.user.create({ data: {
    email: `request-notices-${tag}-${name}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test",
    ...user,
    doctorSecretary: { create: {
      firstName: "Notice", lastName: name, contactNumber: `SEC-${tag}-${name}`,
      employeeNumber: `SEC-${tag}-${name}`, assignedDoctorId: doctor.doctor.id, ...profile,
    } },
  } });
}

try {
  await ensureSystemRoles();
  const [doctorA, doctorB, patient, single, empty, other] = await Promise.all([
    createUser("DOCTOR", "DoctorA"), createUser("DOCTOR", "DoctorB"),
    createUser("PATIENT", "Both"), createUser("PATIENT", "Single"),
    createUser("PATIENT", "Empty"), createUser("PATIENT", "Other"),
  ]);
  const [rateA, rateB] = await Promise.all([doctorA, doctorB].map((doctor) =>
    prisma.doctorServicePriceRule.create({ data: {
      doctorId: doctor.doctor.id, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST",
      name: "Medical certificate", amount: doctor.id === doctorA.id ? 150 : 250,
      createdById: doctor.id, updatedById: doctor.id,
    } }),
  ));
  const [assignedSecretary, secondSecretary, inactiveSecretary, suspendedSecretary, deletedSecretary, unrelatedSecretary] = await Promise.all([
    createSecretary("Assigned", doctorB), createSecretary("Second", doctorB),
    createSecretary("Inactive", doctorB, { isActive: false }),
    createSecretary("Suspended", doctorB, {}, { status: "SUSPENDED" }),
    createSecretary("Deleted", doctorB, {}, { deletedAt: new Date() }),
    createSecretary("Unrelated", doctorA),
  ]);
  const old = await visit(patient, doctorA, "APPOINTMENT", "2026-10-28", "08:00");
  const earlierToday = await visit(patient, doctorA, "APPOINTMENT", "2026-10-30", "08:00");
  const latestAppointment = await visit(patient, doctorB, "APPOINTMENT", "2026-10-30", "10:00");
  const oldSchedule = await visit(patient, doctorB, "SCHEDULE", "2026-10-27", "09:00");
  const latestSchedule = await visit(patient, doctorA, "SCHEDULE", "2026-10-29", "09:00");
  const singleVisit = await visit(single, doctorA, "SCHEDULE", "2026-10-28", "08:00");
  const foreignVisit = await visit(other, doctorA, "APPOINTMENT", "2026-10-29", "08:00");
  const excluded = [];
  for (const [index, status] of ["CONFIRMED", "IN_QUEUE", "COMPLETED", "NO_SHOW", "CANCELLED", "EXPIRED", "REJECTED"].entries()) {
    excluded.push(await visit(patient, doctorB, "APPOINTMENT", status === "COMPLETED" ? "2026-10-31" : "2026-10-30", `${12 + index}:00`, {
      status, ...(status === "COMPLETED" ? {} : { completedAt: null }),
    }));
  }
  const historicRequest = await prisma.medicalRequest.create({ data: {
    patientId: patient.patient.id, appointmentId: old.id, requestType: "MEDICAL_ABSTRACT", purpose: "Historic document",
    preferredDate: new Date("2026-10-20T00:00:00.000Z"),
  } });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const headers = headersFor(patient);
  const input = (appointmentId, priceRuleId = rateB.id) => ({ appointmentId, priceRuleId, requestType: "MEDICAL_CERTIFICATE", purpose: "School requirement" });
  const deliveryRequests = [];

  await check("the visit endpoint requires authentication", async () => {
    assert.equal((await request("/patient/medical-request-visits")).status, 401);
  });
  await check("only the latest completed visit of each booking type is listed across all doctors", async () => {
    const result = await request("/patient/medical-request-visits", headers);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.visits.map((item) => item.id), [latestAppointment.id, latestSchedule.id]);
    assert.equal(result.body.visits[0].doctor.id, doctorB.doctor.id);
    assert.equal(result.body.visits[0].doctor.name, "Visit DoctorB, MD");
    assert.equal(result.body.visits[0].appointmentDate, "2026-10-30");
    assert.ok(result.body.visits.every((item) => item.status === "COMPLETED"));
  });
  await check("one booking type produces one choice and no completed visits produces none", async () => {
    assert.deepEqual((await listPatientMedicalRequestVisits(single.id)).map((item) => item.id), [singleVisit.id]);
    assert.deepEqual(await listPatientMedicalRequestVisits(empty.id), []);
  });
  await check("old, unfinished, future, cancelled and foreign visits cannot create a request or fetch selected-visit rates", async () => {
    const beforeRequests = await prisma.medicalRequest.count();
    const beforePayments = await prisma.paymentRecord.count();
    for (const item of [old, earlierToday, oldSchedule, foreignVisit, ...excluded]) {
      const created = await request("/patient/medical-requests", headers, input(item.id));
      assert.equal(created.status, 409, JSON.stringify(created.body));
      assert.equal((await request(`/patient/medical-request-price-rules?appointmentId=${item.id}`, headers)).status, 409);
    }
    assert.equal(await prisma.medicalRequest.count(), beforeRequests);
    assert.equal(await prisma.paymentRecord.count(), beforePayments);
  });
  await check("a request must name a completed visit even when the service is called directly", async () => {
    assert.equal((await request("/patient/medical-requests", headers, input(undefined))).status, 400);
    await assert.rejects(createPatientMedicalRequest(patient.id, input(undefined)), /Choose a completed visit/);
  });
  await check("both latest booking types can submit requests using their own doctor's prices", async () => {
    for (const [item, rule, amount, deliveryMethod, doctor] of [
      [latestAppointment, rateB, 250, "ONLINE", doctorB],
      [latestSchedule, rateA, 150, "HOSPITAL_PICKUP", doctorA],
    ]) {
      const prices = await request(`/patient/medical-request-price-rules?appointmentId=${item.id}`, headers);
      assert.equal(prices.status, 200);
      assert.equal(prices.body.priceRules[0].priceRule.amount, amount);
      const created = await request("/patient/medical-requests", headers, { ...input(item.id, rule.id), deliveryMethod });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.request.appointment.id, item.id);
      assert.equal(created.body.request.priceRule.amount, amount);
      assert.equal(created.body.request.deliveryMethod, deliveryMethod);
      assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: created.body.request.id } })).deliveryMethod, deliveryMethod);
      const bill = await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: created.body.request.id } });
      assert.equal(bill.doctorServicePriceRuleId, rule.id);
      assert.equal(Number(bill.amountDue), amount);
      deliveryRequests.push({ id: created.body.request.id, bill, doctor, deliveryMethod });
    }
    assert.equal((await request("/patient/medical-requests", headers, input(latestAppointment.id, rateA.id))).status, 409);
  });
  await check("requests notify the doctor and active assigned secretaries only after verified payment, once", async () => {
    const item = deliveryRequests.find((entry) => entry.doctor.id === doctorB.id);
    await checkStaffNotifications();
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: item.id } }), 0);
    await prisma.paymentRecord.update({ where: { id: item.bill.id }, data: { status: "VERIFIED", amountPaid: item.bill.amountDue, verifiedAt: new Date() } });
    await prisma.$transaction(db => processMedicalRequestPayment(db, item.id));
    const notices = await prisma.notification.findMany({ where: { medicalRequestId: item.id, title: "New medical request" } });
    assert.deepEqual(notices.map((notice) => notice.userId).sort(), [doctorB.id, assignedSecretary.id, secondSecretary.id].sort());
    assert.ok(notices.every((notice) => notice.appointmentId === latestAppointment.id && notice.channel === "IN_APP" && notice.readAt === null));
    assert.ok(notices.every((notice) => !/approval|approve/i.test(notice.message)));
    for (const recipient of [doctorB, assignedSecretary, secondSecretary]) {
      const inbox = await listUserNotifications(recipient.id, true);
      assert.ok(inbox.notifications.some((notice) => notice.medicalRequestId === item.id));
      assert.ok(inbox.unreadCount > 0);
    }
    const stored = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: item.id } });
    assert.equal(stored.status, "PENDING");
    assert.equal(stored.approvedAt, null);
    assert.equal(stored.reviewedBySecretaryId, null);
    await checkStaffNotifications();
    await checkStaffNotifications();
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: item.id, title: "New medical request" } }), 3);
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: item.id, userId: { in: [inactiveSecretary.id, suspendedSecretary.id, deletedSecretary.id, unrelatedSecretary.id, patient.id] } } }), 0);
  });
  await check("the doctor is notified even when no active secretary is assigned", async () => {
    await prisma.doctorSecretary.updateMany({ where: { userId: { in: [assignedSecretary.id, secondSecretary.id] } }, data: { isActive: false } });
    try {
      const created = await createPatientMedicalRequest(patient.id, input(latestAppointment.id));
      await prisma.paymentRecord.update({ where: { medicalRequestId: created.id }, data: { status: "VERIFIED", amountPaid: 250, verifiedAt: new Date() } });
      await prisma.$transaction(db => processMedicalRequestPayment(db, created.id));
      const notices = await prisma.notification.findMany({ where: { medicalRequestId: created.id } });
      assert.deepEqual(notices.map((notice) => notice.userId), [doctorB.id]);
    } finally {
      await prisma.doctorSecretary.updateMany({ where: { userId: { in: [assignedSecretary.id, secondSecretary.id] } }, data: { isActive: true } });
    }
  });
  await check("audit failure rolls back the request and immediately posted bill", async () => {
    const before = await Promise.all([prisma.medicalRequest.count(), prisma.paymentRecord.count(), prisma.notification.count()]);
    const originalTransaction = prisma.$transaction;
    prisma.$transaction = function (operation, options) {
      return originalTransaction.call(prisma, (transaction) => operation(new Proxy(transaction, {
        get(target, property) {
          if (property !== "auditTrail") return Reflect.get(target, property);
          return new Proxy(target.auditTrail, {
            get(model, method) {
              if (method === "create") return async () => { throw new Error("Simulated medical request audit failure"); };
              const value = Reflect.get(model, method);
              return typeof value === "function" ? value.bind(model) : value;
            },
          });
        },
      })), options);
    };
    try {
      await assert.rejects(createPatientMedicalRequest(patient.id, input(latestAppointment.id)), /Simulated medical request audit failure/);
    } finally {
      prisma.$transaction = originalTransaction;
    }
    assert.deepEqual(await Promise.all([prisma.medicalRequest.count(), prisma.paymentRecord.count(), prisma.notification.count()]), before);
  });
  await check("invalid delivery choices are rejected and older clients default to online without saving release dates", async () => {
    const count = await prisma.medicalRequest.count();
    assert.equal((await request("/patient/medical-requests", headers, { ...input(latestAppointment.id), deliveryMethod: "EMAIL" })).status, 400);
    assert.equal(await prisma.medicalRequest.count(), count);
    const created = await request("/patient/medical-requests", headers, {
      ...input(latestAppointment.id), preferredDate: "2020-01-01",
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.request.deliveryMethod, "ONLINE");
    assert.equal(created.body.request.preferredDate, "");
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: created.body.request.id } })).preferredDate, null);
  });
  await check("delivery messages distinguish online release from completed hospital handover", async () => {
    for (const item of deliveryRequests) {
      await prisma.paymentRecord.update({ where: { id: item.bill.id }, data: { status: "UNPAID", amountPaid: 0, verifiedAt: null } });
      await prisma.medicalRequest.update({ where: { id: item.id }, data: {
        status: "READY_FOR_RELEASE", documentFileName: "certificate.pdf", documentStoragePath: `fixture/${item.id}.pdf`,
      } });
      await assert.rejects(releaseDoctorMedicalRequest(item.doctor.id, item.id), /Payment for this medical request must be verified/);
      await prisma.paymentRecord.update({ where: { id: item.bill.id }, data: {
        status: "VERIFIED", amountPaid: item.bill.amountDue, isPosted: true, verifiedAt: new Date(),
      } });
      const released = await releaseDoctorMedicalRequest(item.doctor.id, item.id);
      assert.equal(released.status, "RELEASED");
      assert.equal(released.deliveryMethod, item.deliveryMethod);
      const notice = await prisma.notification.findFirstOrThrow({ where: { medicalRequestId: item.id, userId: patient.id }, orderBy: { createdAt: "desc" } });
      if (item.deliveryMethod === "HOSPITAL_PICKUP") {
        assert.match(notice.title, /completed/);
        assert.match(notice.message, /was handed to you at the hospital/);
      } else {
        assert.match(notice.title, /ready online/);
        assert.match(notice.message, /download your copy/);
      }
    }
    const payments = await request("/patient/payments?view=HISTORY", headers);
    assert.equal(payments.status, 200);
    for (const item of deliveryRequests) {
      const record = payments.body.payments.find((payment) => payment.medicalRequest?.id === item.id);
      assert.equal(record.medicalRequest.deliveryMethod, item.deliveryMethod);
      assert.ok(record.medicalRequest.createdAt);
    }
  });
  await check("older requests remain in history after their visit is no longer eligible", async () => {
    const history = await request("/patient/medical-requests", headers);
    assert.equal(history.status, 200);
    assert.equal(history.body.requests.find((item) => item.id === historicRequest.id).appointment.id, old.id);
    assert.equal(history.body.requests.find((item) => item.id === historicRequest.id).deliveryMethod, "ONLINE");
    assert.equal(history.body.requests.find((item) => item.id === historicRequest.id).preferredDate, "2026-10-20");
  });
  await check("a newly completed visit invalidates a stale selection before saving", async () => {
    const fresh = await visit(patient, doctorA, "APPOINTMENT", "2026-10-30", "11:00");
    assert.equal((await request("/patient/medical-requests", headers, input(latestAppointment.id))).status, 409);
    assert.deepEqual((await listPatientMedicalRequestVisits(patient.id)).map((item) => item.id), [fresh.id, latestSchedule.id]);
  });
  await check("same-date and same-time visits resolve deterministically using completion time and id", async () => {
    const tie = await visit(single, doctorB, "SCHEDULE", "2026-10-28", "08:00", { completedAt: new Date("2026-10-28T09:00:00Z") });
    await prisma.appointment.update({ where: { id: singleVisit.id }, data: { completedAt: new Date("2026-10-28T10:00:00Z") } });
    assert.equal((await listPatientMedicalRequestVisits(single.id))[0].id, singleVisit.id);
    await prisma.appointment.update({ where: { id: tie.id }, data: { completedAt: new Date("2026-10-28T10:00:00Z") } });
    assert.equal((await listPatientMedicalRequestVisits(single.id))[0].id, [singleVisit.id, tie.id].sort().at(-1));
  });
  console.log(`${checks} medical request visit checks passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  mock.timers.reset();
  await prisma.$disconnect();
}

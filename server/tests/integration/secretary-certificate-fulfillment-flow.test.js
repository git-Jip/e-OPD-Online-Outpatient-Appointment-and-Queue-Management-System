import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { deleteMedicalRequestDocument } from "../../src/services/documentStorageService.js";
import { reconcilePaidMedicalRequests } from "../../src/services/medicalRequestService.js";

// No clinical fixture or payment action may run against the application's database.
assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(env.STORAGE_DRIVER, "local");
mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-30T10:00:00+08:00") });

const tag = randomUUID().slice(0, 8);
const certificateIds = new Set();
let server;
let baseUrl;
let checks = 0;
const check = async (name, run) => {
  mock.timers.tick(61000);
  await run();
  checks++;
  console.log(`PASS ${name}`);
};

function headersFor(account, role) {
  return { "Content-Type": "application/json", Authorization: `Bearer ${jwt.sign({ role,
    sessionVersion: getSessionVersion(account.passwordHash) }, env.JWT_SECRET,
  { subject: account.id, expiresIn: "1h" })}` };
}

async function api(route, { headers, method = "GET", body } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, headers: response.headers,
    body: type.includes("application/pdf") ? Buffer.from(await response.arrayBuffer())
      : type.includes("application/json") ? await response.json() : { message: await response.text() } };
}

async function createUser(code, label, extra = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  return prisma.user.create({ data: {
    roleId: role.id, email: `fulfillment-${tag}-${label}@eopd.test`,
    termsAcceptedAt: new Date(), termsVersion: "test", ...extra,
    ...(code === "DOCTOR" ? { doctor: { create: {
      firstName: "Fulfillment", lastName: label, contactNumber: `DOC-${tag}-${label}`,
      licenseNumber: `PRC-${tag}-${label}`, specialization: "Internal Medicine",
    } } } : { patient: { create: {
      firstName: "Fulfillment", lastName: label, contactNumber: `PAT-${tag}-${label}`,
      dateOfBirth: new Date("1995-03-20"), addressLine: "Fixture patient address",
    } } }),
  }, include: { doctor: true, patient: true } });
}

async function secretaryFor(doctor, label, isActive = true) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } });
  return prisma.user.create({ data: {
    roleId: role.id, email: `fulfillment-${tag}-${label}@eopd.test`,
    termsAcceptedAt: new Date(), termsVersion: "test",
    doctorSecretary: { create: {
      firstName: "Fulfillment", lastName: label, contactNumber: `SEC-${tag}-${label}`,
      employeeNumber: `SEC-${tag}-${label}`, assignedDoctorId: doctor.doctor.id, isActive,
    } },
  } });
}

const draft = {
  template: "PATIENT_SCOPE_V1", statement: "The patient was examined at the outpatient department.",
  recommendations: "The patient may resume usual activities as advised by the examining physician.",
  issueDate: "2026-10-30", validUntil: "",
};

try {
  await ensureSystemRoles();
  const [doctor, foreignDoctor, online, otherPatient, counter] = await Promise.all([
    createUser("DOCTOR", "Doctor"), createUser("DOCTOR", "ForeignDoctor"),
    createUser("PATIENT", "Online", { firebaseUid: `supabase:${randomUUID()}` }),
    createUser("PATIENT", "OtherPatient", { firebaseUid: `supabase:${randomUUID()}` }),
    createUser("PATIENT", "Counter", { accountOrigin: "STAFF_REGISTERED" }),
  ]);
  const [secretary, foreignSecretary, inactiveSecretary] = await Promise.all([
    secretaryFor(doctor, "Secretary"), secretaryFor(foreignDoctor, "ForeignSecretary"),
    secretaryFor(doctor, "InactiveSecretary", false),
  ]);
  const doctorHeaders = headersFor(doctor, "DOCTOR");
  const secretaryHeaders = headersFor(secretary, "DOCTOR_SECRETARY");
  const foreignHeaders = headersFor(foreignSecretary, "DOCTOR_SECRETARY");
  const inactiveHeaders = headersFor(inactiveSecretary, "DOCTOR_SECRETARY");
  const patientHeaders = headersFor(online, "PATIENT");
  const otherPatientHeaders = headersFor(otherPatient, "PATIENT");
  const signatureImage = await sharp({ create: { width: 120, height: 40, channels: 4,
    background: { r: 10, g: 20, b: 30, alpha: 0.8 } } }).png().toBuffer();
  await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: {
    dataUrl: `data:image/png;base64,${signatureImage.toString("base64")}`, mimeType: "image/png",
    width: 120, height: 40, updatedAt: new Date().toISOString(),
  } } });
  const price = await prisma.doctorServicePriceRule.create({ data: {
    doctorId: doctor.doctor.id, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST",
    name: "Medical certificate", amount: 200, createdById: doctor.id, updatedById: doctor.id,
  } });

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  async function prepare(patient = online, deliveryMethod = "HOSPITAL_PICKUP", finalize = true, certificateDraft = draft) {
    const created = await api("/doctor/certificates", { headers: doctorHeaders, method: "POST", body: {
      ...(typeof patient === "string" ? { recipientName: patient } : { patientId: patient.patient.id }),
      appointmentId: null, purpose: "Employment requirement",
      deliveryMethod, idempotencyKey: randomUUID(),
    } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.certificateId;
    certificateIds.add(id);
    if (!finalize) return { id };
    const finished = await api(`/doctor/certificates/${id}/finalize`, {
      headers: doctorHeaders, method: "POST", body: { draft: certificateDraft, revision: 0, confirmed: true },
    });
    assert.equal(finished.status, 201, JSON.stringify(finished.body));
    const certificate = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id }, include: {
      request: { include: { paymentRecord: true } },
    } });
    return { id, requestId: certificate.requestId, paymentId: certificate.request.paymentRecord.id,
      documentStoragePath: certificate.documentStoragePath,
      token: new URL(finished.body.certificate.verificationUrl).pathname.split("/").at(-1) };
  }
  const fulfill = (record, action, headers = secretaryHeaders) => api(`/doctor/medical-requests/${record.requestId}/fulfill`, {
    headers, method: "PATCH", body: { action },
  });
  const print = (record, headers = secretaryHeaders) => api(`/doctor/medical-requests/${record.requestId}/document`, { headers });
  const receiveCash = async (record) => {
    const result = await api(`/doctor/medical-requests/${record.requestId}/payment`, {
      headers: secretaryHeaders, method: "POST", body: {
        servicePriceRuleId: price.id, subtotal: 200, totalDiscount: 0, amountPaid: 200,
        method: "CASH", paymentProvider: "", externalReference: "",
      },
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.payment.id, record.paymentId);
    assert.equal(result.body.payment.status, "VERIFIED");
  };
  let pickup;
  let digital;
  let counterCertificate;

  await check("doctor signing creates an independent certificate bill for either delivery method", async () => {
    pickup = await prepare();
    digital = await prepare(online, "ONLINE");
    counterCertificate = await prepare(counter);
    for (const record of [pickup, digital, counterCertificate]) {
      const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: record.requestId }, include: { paymentRecord: true } });
      assert.equal(request.status, "READY_FOR_RELEASE");
      assert.equal(request.completedAt, null);
      assert.equal(request.completedById, null);
      assert.equal(request.paymentRecord.status, "UNPAID");
    }
    const listed = await api("/doctor/medical-requests", { headers: secretaryHeaders });
    assert.equal(listed.status, 200);
    const patientRecord = listed.body.requests.find((item) => item.id === pickup.requestId);
    const counterRecord = listed.body.requests.find((item) => item.id === counterCertificate.requestId);
    assert.equal(patientRecord.patient.hasOnlineAccount, true);
    assert.equal(counterRecord.patient.hasOnlineAccount, false);
  });

  await check("only an active assigned secretary may print or fulfill the request", async () => {
    for (const [headers, expected] of [[undefined, 401], [doctorHeaders, 403], [patientHeaders, 403], [foreignHeaders, 404], [inactiveHeaders, 404]]) {
      assert.equal((await api(`/doctor/medical-requests/${pickup.requestId}/document`, { headers })).status, expected);
      assert.equal((await api(`/doctor/medical-requests/${pickup.requestId}/fulfill`, {
        headers, method: "PATCH", body: { action: "COMPLETE_PICKUP" },
      })).status, expected);
    }
    const invalid = await fulfill(pickup, "COLLECTED");
    assert.equal(invalid.status, 400, JSON.stringify(invalid.body));
  });

  await check("a paid consultation never unlocks an unpaid certificate bill", async () => {
    const appointment = await prisma.appointment.create({ data: {
      patientId: online.patient.id, doctorId: doctor.doctor.id, appointmentDate: new Date("2026-10-30"),
      startTime: "08:00", endTime: "08:30", source: "ONLINE", bookingPath: "APPOINTMENT",
      status: "COMPLETED", completedAt: new Date(), bookedById: doctor.id,
      paymentRecord: { create: { subtotal: 200, amountDue: 200, amountPaid: 200, method: "CASH",
        status: "VERIFIED", isPosted: true, verifiedAt: new Date() } },
    } });
    assert.ok(appointment.id);
    for (const result of [await print(pickup), await fulfill(pickup, "COMPLETE_PICKUP")]) {
      assert.equal(result.status, 409, JSON.stringify(result.body));
    }
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: pickup.requestId } });
    assert.equal(request.status, "READY_FOR_RELEASE");
    assert.equal(request.completedAt, null);
    const paidNotices = await prisma.notification.findMany({ where: {
      medicalRequestId: pickup.requestId, title: "Patient payment verified",
    } });
    assert.equal(paidNotices.length, 0);
  });

  await check("paid pickup certificates print before handover without completing or becoming public", async () => {
    await receiveCash(pickup);
    const paidNotices = await prisma.notification.findMany({ where: {
      medicalRequestId: pickup.requestId, title: "Patient payment verified",
    } });
    assert.equal(paidNotices.length, 1);
    assert.equal(paidNotices[0].userId, secretary.id);
    const result = await print(pickup);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.subarray(0, 5).toString(), "%PDF-");
    assert.match(result.headers.get("cache-control"), /no-store/);
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: pickup.requestId } });
    assert.equal(request.status, "READY_FOR_RELEASE");
    assert.equal(request.completedAt, null);
    assert.equal((await api(`/certificates/verify/${pickup.token}`)).status, 404);
    assert.equal((await fulfill(pickup, "SEND_ONLINE")).status, 409);
    assert.equal((await api(`/patient/medical-requests/${pickup.requestId}/document`, { headers: patientHeaders })).status, 404);
  });

  await check("pickup completion is atomic and retries preserve one secretary handover audit", async () => {
    const beforeNotices = await prisma.notification.count({ where: { medicalRequestId: pickup.requestId } });
    const results = await Promise.all([1, 2].map(() => fulfill(pickup, "COMPLETE_PICKUP")));
    for (const result of results) assert.equal(result.status, 200, JSON.stringify(result.body));
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: pickup.requestId } });
    const certificate = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: pickup.id } });
    assert.equal(request.status, "RELEASED");
    assert.equal(certificate.status, "ISSUED");
    assert.ok(request.completedAt);
    assert.equal(request.completedById, secretary.id);
    assert.ok(request.releasedAt);
    assert.ok(certificate.issuedAt);
    assert.equal(request.releasedByDoctorId, null);
    assert.equal(request.mailboxReadAt, null);
    assert.equal(results[0].body.request.completedAt, request.completedAt.toISOString());
    const audits = await prisma.auditTrail.findMany({ where: { actorUserId: secretary.id, entityId: pickup.requestId } });
    assert.equal(audits.filter((entry) => /COMPLET|FULFILL|RELEAS/.test(entry.action)).length, 1);
    const afterNotices = await prisma.notification.count({ where: { medicalRequestId: pickup.requestId } });
    assert.ok(afterNotices - beforeNotices <= 1);
    await fulfill(pickup, "COMPLETE_PICKUP");
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: pickup.requestId } })).completedAt.toISOString(), request.completedAt.toISOString());
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: pickup.requestId } }), afterNotices);
    const verified = await api(`/certificates/verify/${pickup.token}`);
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.verified, true);
    assert.equal(Object.hasOwn(verified.body, "patientName"), false);
  });

  await check("completed pickup copies stay outside the patient's download and read inbox", async () => {
    for (const [headers, readStatus] of [[patientHeaders, 409], [otherPatientHeaders, 404]]) {
      assert.equal((await api(`/patient/medical-requests/${pickup.requestId}/document`, { headers })).status, 404);
      assert.equal((await api(`/patient/medical-requests/${pickup.requestId}/read`, { headers, method: "PATCH" })).status, readStatus);
    }
    assert.equal((await print(pickup)).status, 200);
    assert.equal((await fulfill(pickup, "SEND_ONLINE")).status, 409);
  });

  await check("verified payment automatically sends one online copy and notifies the assigned secretary", async () => {
    assert.equal((await fulfill(digital, "SEND_ONLINE")).status, 409);
    const before = await prisma.notification.count({ where: {
      userId: online.id, medicalRequestId: digital.requestId, title: "Your document is ready online",
    } });
    await receiveCash(digital);
    assert.equal((await fulfill(digital, "COMPLETE_PICKUP")).status, 409);
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: digital.requestId } });
    const certificate = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: digital.id } });
    assert.equal(request.status, "RELEASED");
    assert.ok(request.completedAt);
    assert.ok(request.releasedAt);
    assert.equal(request.completedById, null);
    assert.equal(request.releasedByDoctorId, null);
    assert.equal(certificate.status, "ISSUED");
    assert.equal(certificate.issuedAt.toISOString(), request.releasedAt.toISOString());
    const paidNotices = await prisma.notification.findMany({ where: {
      medicalRequestId: digital.requestId, title: "Patient payment verified",
    } });
    assert.equal(paidNotices.length, 1);
    assert.equal(paidNotices[0].userId, secretary.id);
    assert.equal(paidNotices[0].deduplicationKey, `staff:payment-verified:${digital.paymentId}:${secretary.id}`);
    const after = await prisma.notification.count({ where: {
      userId: online.id, medicalRequestId: digital.requestId, title: "Your document is ready online",
    } });
    assert.equal(after, before + 1);
    const retry = await fulfill(digital, "SEND_ONLINE");
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.equal(retry.body.request.completedAt, request.completedAt.toISOString());
    await reconcilePaidMedicalRequests();
    assert.equal(await prisma.notification.count({ where: {
      userId: online.id, medicalRequestId: digital.requestId, title: "Your document is ready online",
    } }), after);
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: digital.requestId, title: "Patient payment verified",
    } }), 1);
    const automaticAudits = await prisma.auditTrail.findMany({ where: {
      entityId: digital.requestId, action: "MEDICAL_REQUEST_FULFILLED",
    } });
    assert.equal(automaticAudits.length, 1);
    assert.equal(automaticAudits[0].actorUserId, null);
    assert.equal(automaticAudits[0].newValues.automatic, true);
    const downloaded = await api(`/patient/medical-requests/${digital.requestId}/document`, { headers: patientHeaders });
    assert.equal(downloaded.status, 200, JSON.stringify(downloaded.body));
    assert.equal(downloaded.body.subarray(0, 5).toString(), "%PDF-");
    assert.equal((await api(`/patient/medical-requests/${digital.requestId}/read`, { headers: patientHeaders, method: "PATCH" })).status, 200);
    assert.equal((await api(`/patient/medical-requests/${digital.requestId}/document`, { headers: otherPatientHeaders })).status, 404);
  });

  await check("walk-in patients without accounts can pay and complete at the counter", async () => {
    await receiveCash(counterCertificate);
    assert.equal((await print(counterCertificate)).status, 200);
    assert.equal((await fulfill(counterCertificate, "SEND_ONLINE")).status, 409);
    const before = await prisma.notification.count({ where: { userId: counter.id, medicalRequestId: counterCertificate.requestId } });
    const result = await fulfill(counterCertificate, "COMPLETE_PICKUP");
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.request.status, "RELEASED");
    assert.equal(result.body.request.patient.hasOnlineAccount, false);
    assert.equal(await prisma.notification.count({ where: { userId: counter.id, medicalRequestId: counterCertificate.requestId } }), before);
  });

  await check("a fully discounted online certificate sends without recording received cash", async () => {
    const discounted = await prepare(online, "ONLINE");
    const result = await api(`/doctor/medical-requests/${discounted.requestId}/payment`, {
      headers: secretaryHeaders, method: "POST", body: {
        servicePriceRuleId: price.id, subtotal: 200, totalDiscount: 200, amountPaid: 0, method: "CASH",
      },
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const settled = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: discounted.paymentId } });
    assert.equal(settled.status, "VERIFIED");
    assert.equal(settled.method, "FULL_DISCOUNT");
    assert.equal(Number(settled.amountPaid), 0);
    assert.equal(settled.paidAt, null);
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: discounted.requestId } });
    assert.equal(request.status, "RELEASED");
    assert.equal(request.completedById, null);
    const settledNotices = await prisma.notification.findMany({ where: {
      medicalRequestId: discounted.requestId, title: "Medical request bill settled",
    } });
    assert.equal(settledNotices.length, 1);
    assert.equal(settledNotices[0].userId, secretary.id);
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: discounted.requestId, userId: online.id, title: "Your document is ready online",
    } }), 1);
    await reconcilePaidMedicalRequests();
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: discounted.requestId, title: "Medical request bill settled",
    } }), 1);
  });

  await check("a request paid before preparation sends as soon as its certificate is signed", async () => {
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, doctorId: doctor.doctor.id, requestType: "MEDICAL_CERTIFICATE",
      deliveryMethod: "ONLINE", status: "IN_REVIEW", purpose: "Already paid document",
      paymentRecord: { create: {
        doctorServicePriceRuleId: price.id, subtotal: 200, amountDue: 200, amountPaid: 200,
        method: "CASH", status: "VERIFIED", isPosted: true, verifiedAt: new Date(), verifiedById: secretary.id,
        lineItems: { create: { label: price.name, amount: 200, sortOrder: 0 } },
      } },
    }, include: { paymentRecord: true } });
    const created = await api(`/doctor/certificates/from-request/${request.id}`, {
      headers: doctorHeaders, method: "POST", body: { template: "PATIENT_SCOPE_V1" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    certificateIds.add(created.body.certificateId);
    const signed = await api(`/doctor/certificates/${created.body.certificateId}/finalize`, {
      headers: doctorHeaders, method: "POST", body: { draft, revision: 0, confirmed: true },
    });
    assert.equal(signed.status, 201, JSON.stringify(signed.body));
    const released = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } });
    assert.equal(released.status, "RELEASED");
    assert.equal(released.completedById, null);
    assert.equal((await prisma.medicalCertificate.findUniqueOrThrow({
      where: { id: created.body.certificateId },
    })).status, "ISSUED");
    assert.equal(await prisma.paymentRecord.count({ where: { medicalRequestId: request.id } }), 1);
    const payment = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: request.paymentRecord.id } });
    assert.equal(payment.status, "VERIFIED");
    assert.equal(Number(payment.amountPaid), 200);
    const noticeQuery = { medicalRequestId: request.id, title: "Patient payment verified", userId: secretary.id };
    assert.equal(await prisma.notification.count({ where: noticeQuery }), 1);
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: request.id, userId: online.id, title: "Your document is ready online",
    } }), 1);
    await reconcilePaidMedicalRequests();
    assert.equal(await prisma.notification.count({ where: noticeQuery }), 1);
  });

  await check("an unregistered recipient can preview, sign, pay and collect a verifiable certificate", async () => {
    const recipientName = "María Test Recipient";
    const recipientDraft = { ...draft, recipientDateOfBirth: "1990-10-31", recipientAddress: "10 Sample Street, Balayan, Batangas" };
    const payload = { recipientName, purpose: "Employment requirement", deliveryMethod: "HOSPITAL_PICKUP" };
    const before = await prisma.patient.count();
    const preview = await api("/doctor/certificates/preview", {
      headers: doctorHeaders, method: "POST", body: { ...payload, draft: recipientDraft },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.subarray(0, 5).toString(), "%PDF-");
    for (const invalid of [
      { ...payload, deliveryMethod: "ONLINE" },
      { ...payload, appointmentId: randomUUID() },
      { ...payload, patientId: online.patient.id },
      { ...payload, recipientName: " " },
    ]) {
      const result = await api("/doctor/certificates", {
        headers: doctorHeaders, method: "POST", body: { ...invalid, idempotencyKey: randomUUID() },
      });
      assert.equal(result.status, 400, JSON.stringify(result.body));
    }
    const record = await prepare(recipientName, "HOSPITAL_PICKUP", true, recipientDraft);
    assert.equal(await prisma.patient.count(), before);
    const version = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { certificateId: record.id } });
    assert.equal(version.snapshot.patientName, recipientName);
    assert.equal(version.snapshot.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(version.snapshot.patientAddress, recipientDraft.recipientAddress);
    const list = await api("/doctor/certificates?search=Recipient", { headers: doctorHeaders });
    assert.equal(list.body.certificates.find((item) => item.id === record.id)?.patient.name, recipientName);
    const editor = await api(`/doctor/certificates/${record.id}`, { headers: doctorHeaders });
    assert.equal(editor.body.context.patientId, null);
    assert.equal(editor.body.context.patientName, recipientName);
    assert.equal(editor.body.context.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(editor.body.context.patientAddress, recipientDraft.recipientAddress);
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: record.requestId } });
    assert.equal(request.patientId, null);
    assert.equal(request.recipientName, recipientName);
    assert.equal(request.certificateDraft.recipientDateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(request.certificateDraft.recipientAddress, recipientDraft.recipientAddress);
    const listed = await api("/doctor/medical-requests", { headers: secretaryHeaders });
    assert.deepEqual(listed.body.requests.find((item) => item.id === request.id)?.patient, {
      id: null, name: recipientName, contactNumber: null, email: "", hasOnlineAccount: false,
    });
    const posted = await api(`/doctor/medical-requests/${record.requestId}/payment`, {
      headers: secretaryHeaders, method: "POST", body: {
        servicePriceRuleId: price.id, subtotal: 200, totalDiscount: 0, amountPaid: 0, method: "CASH",
      },
    });
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    assert.equal(posted.body.payment.medicalRequest.patient.name, recipientName);
    assert.equal((await print(record)).status, 409);
    assert.equal((await fulfill(record, "SEND_ONLINE")).status, 409);
    await receiveCash(record);
    assert.equal((await print(record)).status, 200);
    assert.equal((await fulfill(record, "COMPLETE_PICKUP")).status, 200);
    const issued = await api(`/doctor/certificates/${record.id}`, { headers: doctorHeaders });
    assert.equal(issued.body.context.canEdit, false);
    assert.equal(issued.body.context.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(issued.body.draft.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(issued.body.context.patientAddress, recipientDraft.recipientAddress);
    assert.equal(issued.body.draft.patientAddress, recipientDraft.recipientAddress);
    assert.equal((await api(`/certificates/verify/${record.token}`)).status, 200);
    assert.equal((await api(`/patient/medical-requests/${record.requestId}/document`, { headers: patientHeaders })).status, 404);
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: record.requestId, userId: { not: secretary.id } } }), 0);
  });

  await check("an online account must still exist at delivery and cannot be bypassed by a saved choice", async () => {
    const missingAccount = await prepare(otherPatient, "ONLINE");
    await prisma.user.update({ where: { id: otherPatient.id }, data: { firebaseUid: null, accountOrigin: "STAFF_REGISTERED" } });
    await receiveCash(missingAccount);
    const result = await fulfill(missingAccount, "SEND_ONLINE");
    assert.equal(result.status, 409, JSON.stringify(result.body));
    const pending = await prisma.medicalRequest.findUniqueOrThrow({
      where: { id: missingAccount.requestId }, include: { paymentRecord: true },
    });
    assert.equal(pending.status, "READY_FOR_RELEASE");
    assert.equal(pending.paymentRecord.status, "VERIFIED");
    assert.equal((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: missingAccount.id } })).status, "READY_FOR_RELEASE");
    await prisma.user.update({ where: { id: otherPatient.id }, data: { firebaseUid: `supabase:${randomUUID()}` } });
    await reconcilePaidMedicalRequests();
    const recovered = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: missingAccount.requestId } });
    assert.equal(recovered.status, "RELEASED");
    assert.equal(recovered.completedById, null);
  });

  await check("unsigned, stale, or mismatched documents cannot print or complete as signed certificates", async () => {
    const original = await prepare();
    await receiveCash(original);
    const before = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: original.requestId } });
    await prisma.medicalRequest.update({ where: { id: original.requestId }, data: { documentStoragePath: `${before.documentStoragePath}.wrong` } });
    for (const response of [await print(original), await fulfill(original, "COMPLETE_PICKUP")]) {
      assert.equal(response.status, 409, JSON.stringify(response.body));
    }
    await prisma.medicalRequest.update({ where: { id: original.requestId }, data: { documentStoragePath: before.documentStoragePath } });
    await prisma.medicalCertificateVersion.updateMany({ where: { certificateId: original.id }, data: { documentStoragePath: `${before.documentStoragePath}.unsigned` } });
    for (const response of [await print(original), await fulfill(original, "COMPLETE_PICKUP")]) {
      assert.equal(response.status, 409, JSON.stringify(response.body));
    }
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: original.requestId } })).completedAt, null);
    assert.equal((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: original.id } })).status, "READY_FOR_RELEASE");
  });

  await check("a mismatched online document preserves verified payment and recovers once its original file is restored", async () => {
    const record = await prepare(online, "ONLINE");
    const before = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: record.requestId } });
    await prisma.medicalRequest.update({
      where: { id: record.requestId }, data: { documentStoragePath: `${before.documentStoragePath}.changed` },
    });
    await receiveCash(record);
    const pending = await prisma.medicalRequest.findUniqueOrThrow({
      where: { id: record.requestId }, include: { paymentRecord: true },
    });
    assert.equal(pending.status, "READY_FOR_RELEASE");
    assert.equal(pending.paymentRecord.status, "VERIFIED");
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: record.requestId, userId: online.id, title: "Your document is ready online",
    } }), 0);
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: record.requestId, userId: secretary.id, title: "Patient payment verified",
    } }), 1);
    await prisma.medicalRequest.update({
      where: { id: record.requestId }, data: { documentStoragePath: before.documentStoragePath },
    });
    await Promise.all([reconcilePaidMedicalRequests(), reconcilePaidMedicalRequests()]);
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: record.requestId } })).status, "RELEASED");
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: record.requestId, userId: online.id, title: "Your document is ready online",
    } }), 1);
    assert.equal(await prisma.notification.count({ where: {
      medicalRequestId: record.requestId, userId: secretary.id, title: "Patient payment verified",
    } }), 1);
  });

  console.log(`${checks} secretary certificate fulfillment groups passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  const documents = certificateIds.size ? await prisma.medicalCertificate.findMany({
    where: { id: { in: [...certificateIds] } }, select: { documentStoragePath: true },
  }).catch(() => []) : [];
  for (const document of documents) {
    if (document.documentStoragePath) await deleteMedicalRequestDocument(document.documentStoragePath).catch(() => {});
  }
  await prisma.$disconnect();
  mock.timers.reset();
}

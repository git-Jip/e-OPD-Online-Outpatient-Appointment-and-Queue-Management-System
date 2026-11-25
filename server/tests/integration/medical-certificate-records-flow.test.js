import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { mock } from "node:test";
import { inflateSync } from "node:zlib";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { operationContext } from "../../src/config/operationContext.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { listMedicalCertificates } from "../../src/services/medicalCertificateService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { deleteMedicalRequestDocument, medicalRequestDocumentDirectory } from "../../src/services/documentStorageService.js";
import { CUSTOM_CERTIFICATE_TEMPLATE, PREDEFINED_CERTIFICATE_TEMPLATE, createEmptyCertificateBody, certificateBodyText } from "../../../shared/certificateBody.js";

// Clinical fixtures may only be created in the throwaway integration database.
assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(env.STORAGE_DRIVER, "local");
mock.timers.enable({ apis: ["Date"], now: new Date("2026-10-30T16:00:00+08:00") });
const tag = randomUUID().slice(0, 8);
const certificateIds = new Set();
const fixturePaths = new Set();
let server;
let baseUrl;
let checks = 0;
const check = async (name, action) => { mock.timers.tick(61000); await action(); checks++; console.log(`PASS ${name}`); };

async function createUser(code, label, extra = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = code === "DOCTOR"
    ? { doctor: { create: { firstName: "Records", lastName: label, contactNumber: `DOC-${tag}-${label}`,
      licenseNumber: `PRC-${tag}-${label}`, specialization: "Internal Medicine", subSpecialization: "GASTRO" } } }
    : { patient: { create: { firstName: "Records", lastName: label, contactNumber: `PAT-${tag}-${label}`,
      dateOfBirth: new Date("1991-02-03"), addressLine: "Private patient address" } } };
  return prisma.user.create({ data: {
    roleId: role.id, email: `certificate-records-${tag}-${label}@eopd.test`, termsAcceptedAt: new Date(),
    termsVersion: "test", ...profile, ...extra,
  }, include: { doctor: true, patient: true } });
}

function headersFor(account, role) {
  return { "Content-Type": "application/json", Authorization: `Bearer ${jwt.sign({ role,
    sessionVersion: getSessionVersion(account.passwordHash) }, env.JWT_SECRET,
  { subject: account.id, expiresIn: "1h" })}` };
}

async function api(path, { headers, method = "GET", body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const pdf = response.headers.get("content-type")?.includes("application/pdf");
  return { status: response.status, headers: response.headers,
    body: pdf ? Buffer.from(await response.arrayBuffer()) : response.headers.get("content-type")?.includes("application/json")
      ? await response.json() : { message: await response.text() } };
}

function pdfText(bytes) {
  const paragraphs = [];
  for (const stream of bytes.toString("latin1").matchAll(/stream\n([\s\S]*?)\nendstream/gu)) {
    let content;
    try { content = inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1"); }
    catch { continue; }
    for (const run of content.matchAll(/\[([^\]]+)\]\s*TJ/gu)) {
      paragraphs.push([...run[1].matchAll(/<([0-9A-Fa-f]+)>/gu)]
        .map((part) => Buffer.from(part[1], "hex").toString("latin1")).join(""));
    }
  }
  return paragraphs.join(" ").replace(/\s+/gu, " ");
}

async function visit(patient, doctor, startTime, extra = {}) {
  return prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, appointmentDate: new Date("2026-10-29"),
    startTime, endTime: "17:00", source: "ONLINE", bookingPath: "APPOINTMENT", status: "COMPLETED",
    completedAt: new Date(), diagnosis: "Private consultation diagnosis", bookedById: doctor.id, ...extra,
  } });
}

const draft = {
  statement: "The patient was examined at the outpatient department and may resume usual activities.",
  recommendations: "Follow the advice confirmed by the examining physician.", issueDate: "2026-10-30", validUntil: "",
};
const durationRest = { type: "DURATION", count: 1, unit: "WEEK" };
const rangeRest = { type: "DATE_RANGE", from: "2026-11-12", to: "2026-11-18" };
const currentRangeRest = { ...rangeRest, from: "2026-10-30" };
const customBody = {
  type: "doc", content: [
    { type: "paragraph", attrs: { textAlign: "center" }, content: [
      { type: "text", text: "Personal certificate heading", marks: [{ type: "bold" }] },
    ] },
    { type: "paragraph", content: [{ type: "text", text: "This text was written and confirmed by the doctor." }] },
    { type: "bulletList", content: [{ type: "listItem", content: [
      { type: "paragraph", content: [{ type: "text", text: "First medical recommendation." }] },
    ] }] },
  ],
};

async function sideEffectCounts() {
  const [requests, payments, notices, versions] = await Promise.all([
    prisma.medicalRequest.count(), prisma.paymentRecord.count(), prisma.notification.count(),
    prisma.medicalCertificateVersion.count(),
  ]);
  return { requests, payments, notices, versions };
}

async function records(headers, query = "") {
  const response = await api(`/doctor/certificates${query}`, { headers });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}

try {
  await ensureSystemRoles();
  const [doctor, foreignDoctor, online, counter, noVisits, deleted, suspended] = await Promise.all([
    createUser("DOCTOR", "Doctor"), createUser("DOCTOR", "Foreign"),
    createUser("PATIENT", "Online", { firebaseUid: `supabase:${randomUUID()}` }),
    createUser("PATIENT", "Counter", { accountOrigin: "STAFF_REGISTERED" }),
    createUser("PATIENT", "NoVisits", { firebaseUid: `supabase:${randomUUID()}` }),
    createUser("PATIENT", "Deleted", { deletedAt: new Date() }),
    createUser("PATIENT", "Suspended", { status: "SUSPENDED" }),
  ]);
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } });
  const secretary = await prisma.user.create({ data: {
    roleId: role.id, email: `certificate-records-${tag}-secretary@eopd.test`, termsAcceptedAt: new Date(), termsVersion: "test",
    doctorSecretary: { create: { firstName: "Records", lastName: "Secretary", assignedDoctorId: doctor.doctor.id,
      employeeNumber: `SEC-${tag}`, contactNumber: `SEC-${tag}` } },
  } });
  const foreignSecretary = await prisma.user.create({ data: {
    roleId: role.id, email: `certificate-records-${tag}-foreign-secretary@eopd.test`, termsAcceptedAt: new Date(), termsVersion: "test",
    doctorSecretary: { create: { firstName: "Records", lastName: "OtherSecretary", assignedDoctorId: foreignDoctor.doctor.id,
      employeeNumber: `SEC-OTHER-${tag}`, contactNumber: `SEC-OTHER-${tag}` } },
  } });
  const [completed, pending, cancelled, foreignVisit, counterVisit] = await Promise.all([
    visit(online, doctor, "08:00"),
    visit(online, doctor, "09:00", { status: "PENDING", completedAt: null }),
    visit(online, doctor, "10:00", { status: "CANCELLED", completedAt: null }),
    visit(online, foreignDoctor, "11:00"),
    visit(counter, doctor, "12:00", { source: "WALK_IN", bookingPath: "SCHEDULE", status: "IN_QUEUE", completedAt: null }),
  ]);
  const doctorHeaders = headersFor(doctor, "DOCTOR");
  const foreignHeaders = headersFor(foreignDoctor, "DOCTOR");
  const secretaryHeaders = headersFor(secretary, "DOCTOR_SECRETARY");
  const patientHeaders = headersFor(online, "PATIENT");
  const noVisitHeaders = headersFor(noVisits, "PATIENT");
  const foreignSecretaryHeaders = headersFor(foreignSecretary, "DOCTOR_SECRETARY");
  const input = (patientId, extra = {}) => ({ patientId, purpose: "Employment requirement", deliveryMethod: "ONLINE",
    idempotencyKey: randomUUID(), ...extra });
  const create = async (body, headers = doctorHeaders) => {
    const result = await api("/doctor/certificates", { headers, method: "POST", body });
    if (result.body.certificateId) certificateIds.add(result.body.certificateId);
    return result;
  };
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  let ownCertificateId;
  let ownRevision;
  let counterCertificateId;
  let finished;
  let customCertificateId;
  let customRevision;

  await check("new custom certificates begin blank and can preview stationery without creating a bill", async () => {
    const before = await sideEffectCounts();
    const details = input(noVisits.patient.id, { template: CUSTOM_CERTIFICATE_TEMPLATE });
    const empty = { template: CUSTOM_CERTIFICATE_TEMPLATE, body: createEmptyCertificateBody() };
    const unsaved = await api("/doctor/certificates/preview", {
      headers: doctorHeaders, method: "POST", body: { ...details, draft: empty },
    });
    assert.equal(unsaved.status, 200);
    const created = await create(details);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    customCertificateId = created.body.certificateId;
    const editor = await api(`/doctor/certificates/${customCertificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.draft.template, CUSTOM_CERTIFICATE_TEMPLATE);
    assert.equal(certificateBodyText(editor.body.draft.body), "");
    customRevision = editor.body.revision;
    const preview = await api(`/doctor/certificates/${customCertificateId}/preview`, {
      headers: doctorHeaders, method: "POST", body: { draft: editor.body.draft },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const text = pdfText(preview.body);
    for (const unwanted of ["To Whom It May Concern", "This medical certificate is issued for", "FINDINGS AND DIAGNOSIS", "REMARKS AND RECOMMENDATIONS"]) {
      assert.ok(!text.includes(unwanted), `Blank custom preview must not insert ${unwanted}`);
    }
    assert.ok(text.includes("MEDICAL CERTIFICATE"));
    assert.ok(text.includes("BBHMC"));
    assert.ok(text.includes("DRAFT"));
    const blankFinish = await api(`/doctor/certificates/${customCertificateId}/finalize`, {
      headers: doctorHeaders, method: "POST", body: { draft: empty, revision: customRevision, confirmed: true },
    });
    assert.equal(blankFinish.status, 400);
    assert.match(blankFinish.body.message, /certificate body/u);
    assert.deepEqual(await sideEffectCounts(), before);
  });

  await check("custom body formatting is preserved and invalid or outdated payloads cannot replace it", async () => {
    const saved = await api(`/doctor/certificates/${customCertificateId}`, {
      headers: doctorHeaders, method: "PUT", body: {
        draft: { template: CUSTOM_CERTIFICATE_TEMPLATE, body: customBody, statement: "Client text must not override the document." }, revision: customRevision,
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(saved.body.draft.body, customBody);
    assert.equal(saved.body.draft.statement, certificateBodyText(customBody));
    customRevision = saved.body.revision;
    const reopened = await api(`/doctor/certificates/${customCertificateId}`, { headers: doctorHeaders });
    assert.deepEqual(reopened.body.draft.body, customBody);
    const before = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: customCertificateId } });
    for (const body of [
      { type: "doc", content: [{ type: "image", attrs: { src: "https://example.invalid/patient.png" } }] },
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Unsafe link", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] },
      { type: "doc", content: [{ type: "paragraph", attrs: { textAlign: "arbitrary-css" } }] },
      { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(10001) }] }] },
    ]) {
      const result = await api(`/doctor/certificates/${customCertificateId}`, { headers: doctorHeaders, method: "PUT",
        body: { draft: { template: CUSTOM_CERTIFICATE_TEMPLATE, body }, revision: customRevision } });
      assert.equal(result.status, 400, JSON.stringify(result.body));
    }
    for (const endpoint of ["", "/preview", "/finalize"]) {
      const result = await api(`/doctor/certificates/${customCertificateId}${endpoint}`, {
        headers: doctorHeaders, method: endpoint ? "POST" : "PUT",
        body: { draft: { statement: "Old clients must not erase formatting." }, revision: customRevision, confirmed: true },
      });
      assert.equal(result.status, 409, JSON.stringify(result.body));
    }
    const foreign = await api(`/doctor/certificates/${customCertificateId}`, {
      headers: foreignHeaders, method: "PUT", body: { draft: { template: CUSTOM_CERTIFICATE_TEMPLATE, body: customBody }, revision: customRevision },
    });
    assert.equal(foreign.status, 404);
    assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: customCertificateId } }), before);
  });

  await check("registered-patient search requires a doctor and includes patients without visits", async () => {
    assert.equal((await api("/doctor/certificates/patients")).status, 401);
    for (const headers of [secretaryHeaders, patientHeaders]) {
      assert.equal((await api("/doctor/certificates/patients", { headers })).status, 403);
      assert.equal((await create(input(online.patient.id), headers)).status, 403);
    }
    const result = await api("/doctor/certificates/patients?search=Records", { headers: doctorHeaders });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.doctor.name, "Records Doctor, MD");
    assert.equal(result.body.doctor.licenseNumber, doctor.doctor.licenseNumber);
    assert.equal(result.body.doctor.specialization, "Internal Medicine");
    assert.equal(result.body.doctor.subSpecialization, "GASTRO");
    const found = result.body.patients;
    assert.ok(found.some((patient) => patient.id === noVisits.patient.id && patient.visits.length === 0));
    assert.equal(found.find((patient) => patient.id === counter.patient.id).hasOnlineAccount, false);
    assert.equal(found.some((patient) => patient.id === deleted.patient.id), false);
    assert.equal(found.some((patient) => patient.id === suspended.patient.id), false);
    const ownedVisits = found.find((patient) => patient.id === online.patient.id).visits;
    for (const expected of [completed, pending, cancelled]) assert.ok(ownedVisits.some((item) => item.id === expected.id));
    assert.equal(ownedVisits.some((item) => item.id === foreignVisit.id), false);
    const searched = await api("/doctor/certificates/patients?search=Records%20NoVisits&pageSize=1", { headers: doctorHeaders });
    assert.equal(searched.status, 200);
    assert.equal(searched.body.patients.length, 1);
    assert.equal(searched.body.patients[0].id, noVisits.patient.id);
    assert.equal(searched.body.patients[0].dateOfBirth, "1991-02-03");
    assert.equal(searched.body.patients[0].patientAddress, "Private patient address");
  });

  await check("manually named recipients keep unknown demographics without inheriting a registered patient's details", async () => {
    const before = await sideEffectCounts();
    const patientsBefore = await prisma.patient.count();
    const created = await create({ recipientName: "Manual Certificate Recipient", purpose: "Medical certificate", deliveryMethod: "HOSPITAL_PICKUP", idempotencyKey: randomUUID() });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.certificateId;
    const editor = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders });
    assert.equal(editor.body.context.patientName, "Manual Certificate Recipient");
    assert.equal(editor.body.context.patientId, null);
    assert.equal(editor.body.context.dateOfBirth, "");
    assert.equal(editor.body.context.patientAddress, "");
    const preview = await api(`/doctor/certificates/${id}/preview`, { headers: doctorHeaders, method: "POST", body: { draft: { ...draft, template: "PATIENT_SCOPE_V1" } } });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.match(pdfText(preview.body), /age not recorded/u);
    const recipientDraft = { ...draft, template: PREDEFINED_CERTIFICATE_TEMPLATE, recipientDateOfBirth: "1990-10-31", recipientAddress: "10 Sample Street, Balayan, Batangas" };
    const unsaved = await api("/doctor/certificates/preview", { headers: doctorHeaders, method: "POST",
      body: { recipientName: "Unsaved Recipient", purpose: "Medical certificate", deliveryMethod: "HOSPITAL_PICKUP", draft: recipientDraft } });
    assert.equal(unsaved.status, 200, JSON.stringify(unsaved.body));
    assert.match(pdfText(unsaved.body), /Unsaved Recipient, 35 years old/u);
    assert.match(pdfText(unsaved.body), /presently residing at 10 Sample Street, Balayan, Batangas/u);
    let saved = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "PUT",
      body: { draft: recipientDraft, revision: editor.body.revision } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.context.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(saved.body.context.patientAddress, recipientDraft.recipientAddress);
    const reopened = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders });
    assert.equal(reopened.body.draft.recipientDateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(reopened.body.context.dateOfBirth, recipientDraft.recipientDateOfBirth);
    assert.equal(reopened.body.draft.recipientAddress, recipientDraft.recipientAddress);
    assert.equal(reopened.body.context.patientAddress, recipientDraft.recipientAddress);
    for (const recipientDateOfBirth of ["2026-10-31", "2000-02-30"]) {
      const rejected = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "PUT",
        body: { draft: { ...recipientDraft, recipientDateOfBirth }, revision: saved.body.revision } });
      assert.equal(rejected.status, 400, JSON.stringify(rejected.body));
    }
    const rejectedAddress = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "PUT",
      body: { draft: { ...recipientDraft, recipientAddress: "a".repeat(501) }, revision: saved.body.revision } });
    assert.equal(rejectedAddress.status, 400, JSON.stringify(rejectedAddress.body));
    const correctedPreview = await api(`/doctor/certificates/${id}/preview`, { headers: doctorHeaders, method: "POST",
      body: { draft: { ...recipientDraft, recipientDateOfBirth: "1990-10-30", recipientAddress: "20 New Street, Balayan, Batangas" } } });
    assert.equal(correctedPreview.status, 200, JSON.stringify(correctedPreview.body));
    assert.match(pdfText(correctedPreview.body), /36 years old/u);
    assert.match(pdfText(correctedPreview.body), /presently residing at 20 New Street, Balayan, Batangas/u);
    saved = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "PUT",
      body: { draft: { ...draft, template: PREDEFINED_CERTIFICATE_TEMPLATE }, revision: saved.body.revision } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.draft.recipientDateOfBirth, recipientDraft.recipientDateOfBirth, "Older clients must preserve the saved birthdate.");
    assert.equal(saved.body.draft.recipientAddress, recipientDraft.recipientAddress, "Older clients must preserve the saved address.");
    for (const template of [CUSTOM_CERTIFICATE_TEMPLATE, PREDEFINED_CERTIFICATE_TEMPLATE]) {
      saved = await api(`/doctor/certificates/${id}/layout`, { headers: doctorHeaders, method: "PATCH",
        body: { template, revision: saved.body.revision } });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      assert.equal(saved.body.draft.recipientDateOfBirth, recipientDraft.recipientDateOfBirth);
      assert.equal(saved.body.draft.recipientAddress, recipientDraft.recipientAddress);
    }
    saved = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "PUT",
      body: { draft: { ...recipientDraft, recipientDateOfBirth: "", recipientAddress: "" }, revision: saved.body.revision } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.context.dateOfBirth, "", "Explicitly clearing the birthdate must clear the calculated age.");
    assert.equal(saved.body.context.patientAddress, "", "Explicitly clearing the address must remove it from the certificate context.");
    assert.equal(await prisma.patient.count(), patientsBefore);
    const removed = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: saved.body.revision } });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.deepEqual(await sideEffectCounts(), before);
  });

  await check("certificate creation without an appointment saves only a private draft", async () => {
    const before = await sideEffectCounts();
    const body = input(noVisits.patient.id, { appointmentId: null });
    const created = await create(body);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    ownCertificateId = created.body.certificateId;
    assert.ok(ownCertificateId);
    const editor = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders });
    assert.equal(editor.status, 200, JSON.stringify(editor.body));
    assert.equal(editor.body.status, "DRAFT");
    assert.equal(editor.body.draft.template, "PATIENT_SCOPE_V1");
    assert.equal(Object.hasOwn(editor.body.draft, "restPeriod"), false, "new certificates must not inherit a rest recommendation");
    assert.equal(editor.body.context.specialization, "Internal Medicine");
    assert.equal(editor.body.context.patientName, "Records NoVisits");
    assert.equal(editor.body.context.dateOfBirth, "1991-02-03");
    assert.equal(editor.body.context.patientAddress, "Private patient address");
    assert.equal(editor.body.context.canEdit, true);
    assert.equal(editor.body.context.consultationDate, "");
    ownRevision = editor.body.revision;
    const saved = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders, method: "PUT",
      body: { draft: { ...draft, statement: "", recommendations: "" }, revision: ownRevision } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.status, "DRAFT");
    assert.equal(saved.body.draft.template, "PATIENT_SCOPE_V1", "Omitting the layout must preserve a saved Predefined draft.");
    ownRevision = saved.body.revision;
    assert.deepEqual(await sideEffectCounts(), before);
    const replay = await create(body);
    assert.equal(replay.status, 201);
    assert.equal(replay.body.certificateId, ownCertificateId);
    assert.equal(replay.body.reused, true);
    assert.equal((await create({ ...body, purpose: "Changed creation intent" })).status, 409);
    assert.deepEqual(await sideEffectCounts(), before);
  });

  await check("rest inputs reject invalid or combined selections without changing the draft", async () => {
    const before = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } });
    for (const restPeriod of [
      { ...durationRest, count: 0 }, { ...durationRest, count: -1 }, { ...durationRest, count: 1.5 },
      { ...durationRest, count: "1" }, { ...durationRest, unit: "YEAR" },
      { ...durationRest, unit: ["WEEK"] },
      { ...rangeRest, to: "2026-02-29" }, { ...rangeRest, to: "2026-10-29" },
      { type: "DATE_RANGE", from: rangeRest.from },
      { ...durationRest, from: rangeRest.from, to: rangeRest.to },
      { ...rangeRest, count: 1, unit: "WEEK" },
    ]) {
      const rejected = await api(`/doctor/certificates/${ownCertificateId}`, {
        headers: doctorHeaders, method: "PUT", body: { draft: { ...draft, restPeriod }, revision: ownRevision },
      });
      assert.equal(rejected.status, 400, JSON.stringify({ restPeriod, response: rejected.body }));
    }
    for (const [endpoint, body] of [
      ["/doctor/certificates/preview", { ...input(noVisits.patient.id), draft: { ...draft, restPeriod: { ...durationRest, count: 0 } } }],
      [`/doctor/certificates/${ownCertificateId}/preview`, { draft: { ...draft, restPeriod: { ...rangeRest, to: "2026-10-29" } } }],
      [`/doctor/certificates/${ownCertificateId}/finalize`, { draft: { ...draft, restPeriod: { ...durationRest, count: 0 } }, revision: ownRevision, confirmed: true }],
    ]) assert.equal((await api(endpoint, { headers: doctorHeaders, method: "POST", body })).status, 400);
    assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } }), before);
  });

  await check("optional visit links accept any own status and reject mismatched or foreign links", async () => {
    for (const appointment of [pending, cancelled]) {
      const created = await create(input(online.patient.id, { appointmentId: appointment.id }));
      assert.equal(created.status, 201, JSON.stringify(created.body));
    }
    const before = await sideEffectCounts();
    assert.equal((await create(input(noVisits.patient.id, { appointmentId: completed.id }))).status, 404);
    assert.equal((await create(input(online.patient.id, { appointmentId: foreignVisit.id }))).status, 404);
    assert.equal((await create(input(deleted.patient.id))).status, 404);
    assert.equal((await create(input(suspended.patient.id))).status, 404);
    assert.equal((await create(input(counter.patient.id))).status, 409);
    const counterCreated = await create(input(counter.patient.id, { deliveryMethod: "HOSPITAL_PICKUP", appointmentId: counterVisit.id }));
    assert.equal(counterCreated.status, 201, JSON.stringify(counterCreated.body));
    counterCertificateId = counterCreated.body.certificateId;
    assert.deepEqual(await sideEffectCounts(), before);
  });

  await check("unsaved and saved previews generate PDFs without creating clinical, billing or version records", async () => {
    const before = await sideEffectCounts();
    const beforeRecords = await records(doctorHeaders);
    for (const [path, body] of [
      ["/doctor/certificates/preview", { ...input(noVisits.patient.id, { appointmentId: null }), draft }],
      [`/doctor/certificates/${ownCertificateId}/preview`, { draft }],
    ]) {
      const result = await api(path, { headers: doctorHeaders, method: "POST", body });
      assert.equal(result.status, 200, Buffer.isBuffer(result.body) ? "PDF" : JSON.stringify(result.body));
      assert.equal(result.body.subarray(0, 5).toString(), "%PDF-");
      assert.match(result.headers.get("cache-control"), /no-store/);
    }
    assert.deepEqual(await sideEffectCounts(), before);
    assert.deepEqual(await records(doctorHeaders), beforeRecords);
    assert.equal((await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders })).body.revision, ownRevision);
  });

  await check("rest ranges start on the hospital date and rest selections survive reopening", async () => {
    const before = await sideEffectCounts();
    for (const [restPeriod, expected] of [
      [durationRest, "The patient is advised to rest for 1 week"],
      [rangeRest, "The patient is advised to rest from October 30, 2026 to November 18, 2026, inclusive"],
      [null, null],
      [durationRest, "The patient is advised to rest for 1 week"],
    ]) {
      const saved = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders, method: "PUT",
        body: { draft: { ...draft, restPeriod }, revision: ownRevision } });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      ownRevision = saved.body.revision;
      const reopened = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders });
      const expectedRestPeriod = restPeriod?.type === "DATE_RANGE" ? currentRangeRest : restPeriod;
      assert.deepEqual(reopened.body.draft.restPeriod, expectedRestPeriod);
      assert.deepEqual((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } })).draft.restPeriod,
        expectedRestPeriod);
      const preview = await api(`/doctor/certificates/${ownCertificateId}/preview`, {
        headers: doctorHeaders, method: "POST", body: { draft },
      });
      assert.equal(preview.status, 200, Buffer.isBuffer(preview.body) ? "PDF" : JSON.stringify(preview.body));
      const text = pdfText(preview.body);
      if (expected) assert.ok(text.includes(expected), text);
      else assert.ok(!text.includes("The patient is advised to rest"), "an explicit clear removes the recommendation");
    }
    const omitted = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders, method: "PUT",
      body: { draft, revision: ownRevision } });
    assert.equal(omitted.status, 200, JSON.stringify(omitted.body));
    assert.deepEqual(omitted.body.draft.restPeriod, durationRest, "older clients must not silently clear saved rest");
    ownRevision = omitted.body.revision;
    const clearPreview = await api(`/doctor/certificates/${ownCertificateId}/preview`, {
      headers: doctorHeaders, method: "POST", body: { draft: { ...draft, restPeriod: null } },
    });
    assert.equal(clearPreview.status, 200);
    assert.ok(!pdfText(clearPreview.body).includes("The patient is advised to rest"), "unsaved removal must be reflected in the preview");
    assert.deepEqual((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } })).draft.restPeriod,
      durationRest, "previewing an unsaved removal must not change the saved recommendation");
    for (const [restPeriod, restEnd] of [
      [rangeRest, "November 18, 2026"],
      [{ type: "DATE_RANGE", to: currentRangeRest.from }, "October 30, 2026"],
    ]) {
      const unsavedPreview = await api("/doctor/certificates/preview", {
        headers: doctorHeaders, method: "POST", body: { ...input(noVisits.patient.id), draft: { ...draft, restPeriod } },
      });
      assert.equal(unsavedPreview.status, 200);
      assert.ok(pdfText(unsavedPreview.body).includes(`who is advised to rest from October 30, 2026 to ${restEnd}, inclusive`));
    }
    assert.deepEqual(await sideEffectCounts(), before);
  });

  await check("certificate editors enforce owner authorization and optimistic draft revisions", async () => {
    for (const [method, suffix, body] of [
      ["GET", "", undefined], ["PUT", "", { draft, revision: ownRevision }],
      ["POST", "/preview", { draft }], ["POST", "/finalize", { draft, revision: ownRevision, confirmed: true }],
      ["GET", "/document", undefined], ["PATCH", "/release", undefined],
    ]) {
      assert.equal((await api(`/doctor/certificates/${ownCertificateId}${suffix}`, { method, body })).status, 401);
      assert.equal((await api(`/doctor/certificates/${ownCertificateId}${suffix}`, { headers: foreignHeaders, method, body })).status, 404);
      assert.equal((await api(`/doctor/certificates/${ownCertificateId}${suffix}`, { headers: secretaryHeaders, method, body })).status, 403);
    }
    const results = await Promise.all(["First draft wording.", "Second draft wording."].map((statement) =>
      api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders, method: "PUT",
        body: { draft: { ...draft, statement }, revision: ownRevision } }),
    ));
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    ownRevision = results.find((result) => result.status === 200).body.revision;
  });

  await check("draft deletion requires the owner, a current revision, and leaves no bill or patient request", async () => {
    const creation = input(noVisits.patient.id);
    const beforeList = await records(doctorHeaders);
    const created = await create(creation);
    assert.equal(created.status, 201);
    const id = created.body.certificateId;
    const listed = (await records(doctorHeaders, "?status=DRAFT")).certificates.find((item) => item.id === id);
    assert.equal(listed.revision, 0);
    assert.equal(listed.canDeleteDraft, true);
    for (const [headers, status] of [[undefined, 401], [foreignHeaders, 404], [secretaryHeaders, 403], [patientHeaders, 403]]) {
      const denied = await api(`/doctor/certificates/${id}`, { headers, method: "DELETE", body: { revision: 0 } });
      assert.equal(denied.status, status, JSON.stringify(denied.body));
    }
    assert.equal((await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: {} })).status, 400);
    const before = await sideEffectCounts();
    const unchanged = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } });
    assert.equal((await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: 1 } })).status, 409);
    assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } }), unchanged);
    assert.deepEqual(await sideEffectCounts(), before);
    const removed = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: 0 } });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal(removed.body.certificateId, id);
    assert.equal(removed.body.message, "Draft deleted.");
    assert.equal((await api(`/doctor/certificates/${id}`, { headers: doctorHeaders })).status, 404);
    assert.equal(await prisma.medicalCertificate.findUnique({ where: { id } }), null);
    const afterList = await records(doctorHeaders);
    assert.equal(afterList.counts.DRAFT, beforeList.counts.DRAFT);
    assert.equal(afterList.certificates.some((item) => item.id === id), false);
    assert.deepEqual(await sideEffectCounts(), before);
    assert.equal(await prisma.auditTrail.count({ where: { actorUserId: doctor.id, action: "MEDICAL_CERTIFICATE_DRAFT_DELETED", entityId: id } }), 1);
    const replay = await create(creation);
    assert.equal(replay.status, 409, JSON.stringify(replay.body));
    assert.equal(await prisma.medicalCertificate.findUnique({ where: { id } }), null);
    assert.equal((await records(doctorHeaders)).counts.DRAFT, beforeList.counts.DRAFT);
  });

  // The signature upload suite owns image validation. A small valid PNG here
  // supplies the already-validated doctor profile value for this lifecycle.
  const signatureImage = await sharp({ create: { width: 120, height: 40, channels: 4,
    background: { r: 10, g: 20, b: 30, alpha: 0.8 } } }).png().toBuffer();
  const signatureDataUrl = `data:image/png;base64,${signatureImage.toString("base64")}`;
  const signature = { dataUrl: signatureDataUrl, mimeType: "image/png", width: 120, height: 40, updatedAt: new Date().toISOString() };
  const price = await prisma.doctorServicePriceRule.create({ data: {
    doctorId: doctor.doctor.id, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST",
    name: "Medical certificate", amount: 150, createdById: doctor.id, updatedById: doctor.id,
  } });

  await check("deleting an attached draft preserves the patient request, bill and notifications", async () => {
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE",
      purpose: "Preserve patient request when deleting its private editor", status: "IN_REVIEW",
      certificateDraft: draft, certificateRevision: 4, paymentRecord: { create: {
        doctorServicePriceRuleId: price.id, subtotal: 150, amountDue: 150, method: "CASH", status: "UNPAID", isPosted: false,
      } },
    } });
    const attached = await api(`/doctor/certificates/from-request/${request.id}`, { headers: doctorHeaders, method: "POST" });
    assert.equal(attached.status, 201, JSON.stringify(attached.body));
    const id = attached.body.certificateId;
    certificateIds.add(id);
    const editor = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders });
    const beforeRequest = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } });
    const beforePayment = await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: request.id } });
    const before = await sideEffectCounts();
    const removed = await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: editor.body.revision } });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    const afterRequest = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } });
    assert.equal(afterRequest.certificateDraft, null);
    assert.equal(afterRequest.certificateRevision, beforeRequest.certificateRevision + 1);
    for (const key of Object.keys(beforeRequest).filter((key) => !["certificateDraft", "certificateRevision", "updatedAt"].includes(key))) {
      assert.deepEqual(afterRequest[key], beforeRequest[key], `The patient request's ${key} must remain unchanged`);
    }
    assert.deepEqual(await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: request.id } }), beforePayment);
    assert.deepEqual(await sideEffectCounts(), before);
    assert.equal(await prisma.medicalCertificate.findUnique({ where: { id } }), null);
    const reopened = await api(`/doctor/certificates/from-request/${request.id}`, { headers: doctorHeaders, method: "POST" });
    assert.equal(reopened.status, 201, JSON.stringify(reopened.body));
    assert.notEqual(reopened.body.certificateId, id);
    certificateIds.add(reopened.body.certificateId);
  });

  await check("historical files, versions, and issue markers prevent deleting a draft", async () => {
    for (const kind of ["issuedAt", "document", "certificateVersion", "requestVersion"]) {
      const created = await create(input(online.patient.id));
      assert.equal(created.status, 201);
      const id = created.body.certificateId;
      const storagePath = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
      if (kind === "issuedAt") {
        await prisma.medicalCertificate.update({ where: { id }, data: { issuedAt: new Date() } });
      } else if (kind === "document") {
        await prisma.medicalCertificate.update({ where: { id }, data: { documentStoragePath: storagePath } });
      } else {
        const request = await prisma.medicalRequest.create({ data: {
          patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE",
          purpose: "Historical certificate retention", status: "IN_REVIEW",
        } });
        await prisma.medicalCertificate.update({ where: { id }, data: { requestId: request.id } });
        await prisma.medicalCertificateVersion.create({ data: {
          certificateId: kind === "certificateVersion" ? id : null, requestId: request.id,
          certificateNumber: `MC-DELETE-BLOCK-${randomUUID()}`, verificationTokenHash: randomBytes(32).toString("hex"),
          snapshot: draft, documentStoragePath: storagePath, generatedByDoctorId: doctor.doctor.id,
        } });
      }
      const before = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } });
      const effects = await sideEffectCounts();
      const row = (await records(doctorHeaders, "?status=DRAFT")).certificates.find((item) => item.id === id);
      assert.equal(row.canDeleteDraft, false, kind);
      assert.equal((await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: before.revision } })).status, 409, kind);
      assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } }), before);
      assert.deepEqual(await sideEffectCounts(), effects);
    }
  });

  await check("finishing requires the doctor's profile signature and creates one billing bridge", async () => {
    const before = await sideEffectCounts();
    const missing = await api(`/doctor/certificates/${ownCertificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft, revision: ownRevision, confirmed: true } });
    assert.equal(missing.status, 409, JSON.stringify(missing.body));
    const drawnBypass = await api(`/doctor/certificates/${ownCertificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft: { ...draft, signature: [[[20, 30], [80, 90], [140, 30]]] }, revision: ownRevision, confirmed: true } });
    assert.equal(drawnBypass.status, 409, JSON.stringify(drawnBypass.body));
    assert.deepEqual(await sideEffectCounts(), before);
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: signature } });
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { specialization: "" } });
    const noSpecialty = await api(`/doctor/certificates/${ownCertificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft: { ...draft, template: "PATIENT_SCOPE_V1", doctorSpecialization: "Spoofed specialty" }, revision: ownRevision, confirmed: true } });
    assert.equal(noSpecialty.status, 409, JSON.stringify(noSpecialty.body));
    assert.deepEqual(await sideEffectCounts(), before);
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { specialization: "Internal Medicine" } });
    const result = await api(`/doctor/certificates/${ownCertificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft: { ...draft, template: "PATIENT_SCOPE_V1", issueDate: "2026-10-01", patientName: "Spoofed identity", patientAddress: "Spoofed address", dateOfBirth: "2000-01-01", recipientDateOfBirth: "2000-01-01", recipientAddress: "Spoofed recipient address", doctorName: "Spoofed doctor", doctorSpecialization: "Spoofed specialty", doctorSubSpecialization: "Spoofed subspecialty" }, revision: ownRevision, confirmed: true } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    finished = result.body;
    const editor = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.status, "READY_FOR_RELEASE");
    ownRevision = editor.body.revision;
    assert.equal(editor.body.versions.length, 1);
    const immutable = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { certificateId: ownCertificateId } });
    assert.equal(immutable.snapshot.patientName, "Records NoVisits");
    assert.equal(immutable.snapshot.dateOfBirth, "1991-02-03");
    assert.equal(immutable.snapshot.patientAddress, "Private patient address");
    assert.equal(immutable.snapshot.doctorName, "Records Doctor, MD");
    assert.equal(immutable.snapshot.template, "PATIENT_SCOPE_V1");
    assert.equal(immutable.snapshot.doctorSpecialization, "Internal Medicine");
    assert.equal(immutable.snapshot.doctorSubSpecialization, "GASTRO");
    assert.equal(immutable.snapshot.issueDate, "2026-10-30");
    assert.deepEqual(immutable.snapshot.restPeriod, durationRest, "finishing without the optional field must preserve the saved selection");
    assert.equal(immutable.snapshot.signatureImage.dataUrl, signature.dataUrl);
    assert.equal(Object.hasOwn(immutable.snapshot, "diagnosis"), false);
    const list = await records(doctorHeaders, "?status=READY_FOR_RELEASE");
    const item = list.certificates.find((certificate) => certificate.id === ownCertificateId);
    assert.ok(item?.requestId);
    const bridge = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: item.requestId }, include: { paymentRecord: true } });
    assert.equal(bridge.isDoctorCreated, true);
    assert.equal(bridge.doctorId, doctor.doctor.id);
    assert.equal(bridge.appointmentId, null);
    assert.equal(bridge.status, "READY_FOR_RELEASE");
    assert.deepEqual(bridge.certificateDraft.restPeriod, durationRest);
    assert.equal(bridge.paymentRecord.status, "UNPAID");
    assert.equal(bridge.paymentRecord.isPosted, false);
    assert.equal(bridge.paymentRecord.doctorServicePriceRuleId, price.id);
    const replacement = new FormData();
    replacement.append("document", new Blob(["%PDF-1.4\nUnsigned raw replacement\n%%EOF"], { type: "application/pdf" }), "unsigned-replacement.pdf");
    replacement.append("issueDate", "2026-10-30");
    const blockedUpload = await fetch(`${baseUrl}/doctor/medical-requests/${bridge.id}/document`, {
      method: "POST", headers: { Authorization: doctorHeaders.Authorization }, body: replacement,
    });
    assert.equal(blockedUpload.status, 409, await blockedUpload.text());
    const unchangedCertificate = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } });
    const unchangedBridge = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: bridge.id } });
    assert.equal(unchangedCertificate.documentStoragePath, bridge.documentStoragePath);
    assert.equal(unchangedBridge.documentStoragePath, bridge.documentStoragePath);
    assert.equal(await prisma.medicalCertificateVersion.count({ where: { certificateId: ownCertificateId } }), 1);
    const worklist = await api("/doctor/payments?type=MEDICAL_REQUEST&status=UNPAID&date=2026-10-30", { headers: secretaryHeaders });
    assert.equal(worklist.status, 200, JSON.stringify(worklist.body));
    const bill = worklist.body.payments.find((payment) => payment.id === bridge.paymentRecord.id);
    assert.equal(bill.medicalRequest.doctor.id, doctor.doctor.id);
    assert.equal(bill.medicalRequest.doctor.name, "Records Doctor, MD");
    const foreignWorklist = await api("/doctor/payments?type=MEDICAL_REQUEST&status=UNPAID", { headers: foreignSecretaryHeaders });
    assert.equal(foreignWorklist.status, 200);
    assert.equal(foreignWorklist.body.payments.some((payment) => payment.id === bill.id), false);
    assert.equal((await api(`/doctor/medical-requests/${bridge.id}/payment`, {
      headers: foreignSecretaryHeaders, method: "POST", body: { servicePriceRuleId: price.id, subtotal: 150, totalDiscount: 0,
        amountPaid: 150, method: "CASH", paymentProvider: "", externalReference: "" },
    })).status, 404);
    for (const [method, suffix, body] of [["POST", "/qr", undefined], ["GET", "/qr", undefined], ["PATCH", "/verify", { status: "VERIFIED" }]]) {
      assert.equal((await api(`/doctor/payments/${bill.id}${suffix}`, { headers: foreignSecretaryHeaders, method, body })).status, 404);
    }
    assert.equal(await prisma.notification.count({ where: { medicalRequestId: bridge.id, title: "New medical request" } }), 0);
    const after = await sideEffectCounts();
    assert.equal(after.requests, before.requests + 1);
    assert.equal(after.payments, before.payments + 1);
    assert.equal(after.versions, before.versions + 1);
    const pdf = await api(`/doctor/certificates/${ownCertificateId}/document`, { headers: doctorHeaders });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
    assert.ok(pdfText(pdf.body).includes("This is to certify that Records NoVisits, 35 years old, presently residing at Private patient address"));
    assert.ok(pdfText(pdf.body).includes("The patient is advised to rest for 1 week."));
    assert.ok(pdfText(pdf.body).includes("FINDINGS AND DIAGNOSIS"));
  });

  await check("payment verification automatically issues the certificate and makes its current QR verifiable", async () => {
    assert.equal((await api(`/doctor/certificates/${ownCertificateId}/release`, { headers: doctorHeaders, method: "PATCH" })).status, 409);
    const listed = await records(doctorHeaders);
    const row = listed.certificates.find((certificate) => certificate.id === ownCertificateId);
    const token = new URL(finished.certificate.verificationUrl).pathname.split("/").at(-1);
    assert.equal((await api(`/certificates/verify/${token}`)).status, 404);
    const billed = await api(`/doctor/medical-requests/${row.requestId}/payment`, { headers: secretaryHeaders, method: "POST", body: {
      servicePriceRuleId: price.id, subtotal: 150, totalDiscount: 0, amountPaid: 150, method: "CASH", paymentProvider: "", externalReference: "",
    } });
    assert.equal(billed.status, 201, JSON.stringify(billed.body));
    assert.equal(billed.body.payment.status, "VERIFIED");
    const paymentHistory = await api("/doctor/payments/history?type=MEDICAL_REQUEST&search=NoVisits", { headers: secretaryHeaders });
    assert.equal(paymentHistory.status, 200, JSON.stringify(paymentHistory.body));
    assert.ok(paymentHistory.body.payments.some((payment) => payment.id === billed.body.payment.id && payment.medicalRequest.doctor.id === doctor.doctor.id));
    const patientPayments = await api("/patient/payments?view=HISTORY", { headers: noVisitHeaders });
    assert.equal(patientPayments.status, 200, JSON.stringify(patientPayments.body));
    assert.equal(patientPayments.body.payments.find((payment) => payment.id === billed.body.payment.id).medicalRequest.doctor.name, "Records Doctor, MD");
    const originalDocument = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } });
    assert.equal(originalDocument.status, "ISSUED");
    const tamperedPath = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
    await fs.writeFile(tamperedPath, Buffer.from("%PDF-1.4\nAn unrelated unsigned PDF\n%%EOF"), { flag: "wx" });
    fixturePaths.add(tamperedPath);
    await prisma.medicalCertificate.update({ where: { id: ownCertificateId }, data: { documentStoragePath: tamperedPath } });
    await prisma.medicalRequest.update({ where: { id: row.requestId }, data: { documentStoragePath: tamperedPath } });
    const beforeTamperedRelease = await sideEffectCounts();
    try {
      for (const endpoint of [`/doctor/certificates/${ownCertificateId}/release`, `/doctor/medical-requests/${row.requestId}/release`]) {
        const rejected = await api(endpoint, { headers: doctorHeaders, method: "PATCH" });
        assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
      }
      assert.equal((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } })).status, "ISSUED");
      assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: row.requestId } })).status, "RELEASED");
      assert.deepEqual(await sideEffectCounts(), beforeTamperedRelease);
    } finally {
      await prisma.medicalCertificate.update({ where: { id: ownCertificateId }, data: { documentStoragePath: originalDocument.documentStoragePath } });
      await prisma.medicalRequest.update({ where: { id: row.requestId }, data: { documentStoragePath: originalDocument.documentStoragePath } });
    }
    const released = await api(`/doctor/certificates/${ownCertificateId}/release`, { headers: doctorHeaders, method: "PATCH" });
    assert.equal(released.status, 200, JSON.stringify(released.body));
    const editor = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.status, "ISSUED");
    assert.equal(editor.body.context.canEdit, false);
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { specialization: "Family Medicine", subSpecialization: null } });
    const preservedEditor = await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders });
    assert.equal(preservedEditor.body.context.specialization, "Internal Medicine");
    assert.equal(preservedEditor.body.context.subSpecialization, "GASTRO");
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { specialization: "Internal Medicine", subSpecialization: "GASTRO" } });
    const bridge = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: row.requestId } });
    assert.equal(bridge.status, "RELEASED");
    const publicRecord = await api(`/certificates/verify/${token}`);
    assert.equal(publicRecord.status, 200, JSON.stringify(publicRecord.body));
    assert.equal(publicRecord.body.verified, true);
    assert.equal(publicRecord.body.doctorName, "Records Doctor, MD");
    assert.equal(Object.hasOwn(publicRecord.body, "patientName"), false);
    assert.equal(Object.hasOwn(publicRecord.body, "diagnosis"), false);
    assert.equal(Object.hasOwn(publicRecord.body, "signature"), false);
    assert.equal(Object.hasOwn(publicRecord.body, "restPeriod"), false, "public verification must not disclose the rest recommendation");
    assert.equal((await api(`/doctor/certificates/${ownCertificateId}`, { headers: doctorHeaders, method: "PUT", body: { draft, revision: ownRevision } })).status, 409);
    assert.equal((await records(doctorHeaders, "?status=ISSUED&search=NoVisits")).certificates[0].id, ownCertificateId);
    assert.equal((await records(foreignHeaders)).certificates.length, 0);
    const exception = await prisma.paymentCheckoutSession.create({ data: {
      paymentId: billed.body.payment.id, lifecycle: "EXCEPTION", reconciliationReason: "AMOUNT_MISMATCH",
      reconciliationStatus: "PENDING", expectedAmountCentavos: 15000, expectedCurrency: "PHP",
      paidAmountCentavos: 10000, paidCurrency: "PHP", gatewaySessionId: `cs_records_${tag}`,
    } });
    const ownExceptions = await api("/doctor/payments/reconciliation", { headers: secretaryHeaders });
    assert.equal(ownExceptions.status, 200, JSON.stringify(ownExceptions.body));
    assert.ok(ownExceptions.body.exceptions.some((item) => item.id === exception.id));
    const foreignExceptions = await api("/doctor/payments/reconciliation", { headers: foreignSecretaryHeaders });
    assert.equal(foreignExceptions.status, 200);
    assert.equal(foreignExceptions.body.exceptions.some((item) => item.id === exception.id), false);
  });

  await check("archiving issued certificates is private, reversible and preserves the signed copy", async () => {
    const original = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } });
    const request = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: original.requestId }, include: { paymentRecord: true } });
    const pdf = await api(`/doctor/certificates/${ownCertificateId}/document`, { headers: doctorHeaders });
    assert.equal(pdf.status, 200);
    const token = new URL(finished.certificate.verificationUrl).pathname.split("/").at(-1);
    const verify = await api(`/certificates/verify/${token}`);
    const sent = await records(doctorHeaders, "?status=ISSUED");
    assert.equal(sent.certificates.find(({ id }) => id === ownCertificateId).archivedAt, null);

    const mutate = (action, headers = doctorHeaders, id = ownCertificateId) =>
      api(`/doctor/certificates/${id}/${action}`, { headers, method: "POST" });
    for (const action of ["archive", "restore"]) {
      assert.equal((await api(`/doctor/certificates/${ownCertificateId}/${action}`, { method: "POST" })).status, 401);
      assert.equal((await mutate(action, foreignHeaders)).status, 404);
      assert.equal((await mutate(action, secretaryHeaders)).status, 403);
      assert.equal((await mutate(action, patientHeaders)).status, 403);
      assert.equal((await mutate(action, doctorHeaders, counterCertificateId)).status, 409);
    }

    const archives = await Promise.all([mutate("archive"), mutate("archive")]);
    for (const result of archives) assert.equal(result.status, 200, JSON.stringify(result.body));
    const archiveDate = archives[0].body.certificate.archivedAt;
    assert.match(archiveDate, /^\d{4}-\d{2}-\d{2}T/u);
    assert.equal(archives[1].body.certificate.archivedAt, archiveDate);
    assert.equal(archives[0].body.certificate.status, "ISSUED");
    assert.equal((await records(doctorHeaders)).certificates.some(({ id }) => id === ownCertificateId), false);
    const archived = await records(doctorHeaders, "?status=ARCHIVED&search=NoVisits");
    assert.equal(archived.counts.ISSUED, sent.counts.ISSUED - 1);
    assert.equal(archived.counts.ARCHIVED, sent.counts.ARCHIVED + 1);
    assert.equal(archived.certificates[0].id, ownCertificateId);
    assert.equal(archived.certificates[0].canDeleteDraft, false);
    assert.deepEqual((await records(doctorHeaders, "?status=ARCHIVED&search=NoMatchingPatient")).certificates, []);
    assert.deepEqual((await records(foreignHeaders, "?status=ARCHIVED")).certificates, []);
    const bootstrapRecords = await prisma.$transaction(transaction =>
      operationContext.run({ transaction }, () => listMedicalCertificates(doctor.id)));
    assert.deepEqual(bootstrapRecords.counts, archived.counts);
    assert.equal(bootstrapRecords.certificates.some(({ id }) => id === ownCertificateId), false);

    const doctorPdf = await api(`/doctor/certificates/${ownCertificateId}/document`, { headers: doctorHeaders });
    const patientPdf = await api(`/patient/medical-requests/${request.id}/document`, { headers: noVisitHeaders });
    assert.equal(doctorPdf.status, 200);
    assert.equal(patientPdf.status, 200);
    assert.deepEqual(doctorPdf.body, pdf.body);
    assert.deepEqual(patientPdf.body, pdf.body);
    assert.deepEqual((await api(`/certificates/verify/${token}`)).body, verify.body);
    assert.deepEqual(await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id }, include: { paymentRecord: true } }), request);
    assert.equal((await api(`/doctor/certificates/${ownCertificateId}`, {
      headers: doctorHeaders, method: "DELETE", body: { revision: original.revision },
    })).status, 409);

    const restores = await Promise.all([mutate("restore"), mutate("restore")]);
    for (const result of restores) {
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.certificate.archivedAt, null);
    }
    const restored = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: ownCertificateId } });
    assert.deepEqual({ ...restored, updatedAt: original.updatedAt }, original);
    assert.deepEqual((await records(doctorHeaders, "?status=ISSUED")).counts, sent.counts);
    assert.deepEqual((await records(doctorHeaders, "?status=ARCHIVED")).certificates, []);

    const audit = await prisma.auditTrail.findMany({
      where: { entityId: ownCertificateId, action: { in: ["MEDICAL_CERTIFICATE_ARCHIVED", "MEDICAL_CERTIFICATE_RESTORED"] } },
      orderBy: { action: "asc" }, select: { action: true, actorUserId: true, oldValues: true, newValues: true },
    });
    assert.deepEqual(audit, [
      { action: "MEDICAL_CERTIFICATE_ARCHIVED", actorUserId: doctor.id, oldValues: { archivedAt: null }, newValues: { archivedAt: archiveDate } },
      { action: "MEDICAL_CERTIFICATE_RESTORED", actorUserId: doctor.id, oldValues: { archivedAt: archiveDate }, newValues: { archivedAt: null } },
    ]);
  });

  await check("patient requests attach once and retain their existing bill and delivery", async () => {
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Patient's original purpose",
      deliveryMethod: "HOSPITAL_PICKUP", status: "PENDING", certificateDraft: { ...draft, restPeriod: rangeRest }, paymentRecord: { create: {
        doctorServicePriceRuleId: price.id, subtotal: 150, amountDue: 150, method: "CASH", status: "UNPAID", isPosted: false,
      } },
    }, include: { paymentRecord: true } });
    const before = await sideEffectCounts();
    const [first, second] = await Promise.all([1, 2].map(() => api(`/doctor/certificates/from-request/${request.id}`, { headers: doctorHeaders, method: "POST" })));
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(first.body.certificateId, second.body.certificateId);
    certificateIds.add(first.body.certificateId);
    const editor = await api(`/doctor/certificates/${first.body.certificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.context.purpose, request.purpose);
    assert.equal(editor.body.context.deliveryMethod, "HOSPITAL_PICKUP");
    assert.deepEqual(editor.body.draft.restPeriod, currentRangeRest, "reopening a draft updates the start shown in the editor");
    const storedDraft = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: first.body.certificateId } });
    assert.deepEqual(storedDraft.draft.restPeriod, rangeRest, "opening the editor does not rewrite the draft");
    assert.deepEqual(await sideEffectCounts(), before);
    const finalized = await api(`/doctor/certificates/${first.body.certificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft, revision: editor.body.revision, confirmed: true } });
    assert.equal(finalized.status, 201, JSON.stringify(finalized.body));
    const prepared = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { certificateId: first.body.certificateId } });
    assert.deepEqual(prepared.snapshot.restPeriod, currentRangeRest);
    assert.deepEqual((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } })).certificateDraft.restPeriod, currentRangeRest);
    assert.equal(await prisma.medicalRequest.count(), before.requests);
    assert.equal(await prisma.paymentRecord.count(), before.payments);
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: request.id } })).id, request.paymentRecord.id);
  });

  await check("a counter draft can finish with an unfinished optional visit and stays separate from patient requests", async () => {
    const result = await api(`/doctor/certificates/${counterCertificateId}/finalize`, { headers: doctorHeaders, method: "POST",
      body: { draft, revision: 0, confirmed: true } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const rows = await records(doctorHeaders);
    assert.ok(rows.counts.DRAFT >= 2);
    assert.ok(rows.counts.READY_FOR_RELEASE >= 2);
    assert.equal(rows.counts.ISSUED, 1);
  });

  await check("prepared and issued certificates cannot be deleted", async () => {
    for (const id of [counterCertificateId, ownCertificateId]) {
      const before = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } });
      const effects = await sideEffectCounts();
      const row = (await records(doctorHeaders)).certificates.find((item) => item.id === id);
      assert.equal(row.canDeleteDraft, false);
      assert.equal((await api(`/doctor/certificates/${id}`, { headers: doctorHeaders, method: "DELETE", body: { revision: before.revision } })).status, 409);
      if (row.status === "READY_FOR_RELEASE") {
        for (const action of ["archive", "restore"]) {
          assert.equal((await api(`/doctor/certificates/${id}/${action}`, { headers: doctorHeaders, method: "POST" })).status, 409);
        }
      }
      assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } }), before);
      assert.deepEqual(await sideEffectCounts(), effects);
    }
  });

  await check("concurrent finishing creates one immutable version and one billing bridge", async () => {
    mock.timers.tick(61000);
    const body = input(noVisits.patient.id, { appointmentId: null });
    const created = await create(body);
    assert.equal(created.status, 201);
    const id = created.body.certificateId;
    const before = await sideEffectCounts();
    const results = await Promise.all([1, 2].map(() => api(`/doctor/certificates/${id}/finalize`, {
      headers: doctorHeaders, method: "POST", body: { draft, revision: 0, confirmed: true },
    })));
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
    const after = await sideEffectCounts();
    assert.equal(after.requests, before.requests + 1);
    assert.equal(after.payments, before.payments + 1);
    assert.equal(after.versions, before.versions + 1);
    assert.equal(await prisma.medicalCertificateVersion.count({ where: { certificateId: id } }), 1);
    const stored = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id } });
    assert.equal(stored.status, "READY_FOR_RELEASE");
    assert.equal(stored.revision, 1);
    assert.equal(await prisma.paymentRecord.count({ where: { medicalRequestId: stored.requestId } }), 1);
  });

  await check("attaching an older released certificate preserves its document and verification URL", async () => {
    mock.timers.tick(61000);
    const token = randomBytes(32).toString("base64url");
    const oldFile = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
    const pdf = Buffer.from("%PDF-1.4\nPreserved legacy certificate fixture\n%%EOF");
    const originalRestPeriod = { type: "DATE_RANGE", from: "2026-10-29", to: "2026-10-31" };
    await fs.writeFile(oldFile, pdf, { flag: "wx" });
    fixturePaths.add(oldFile);
    const oldRequest = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE",
      purpose: "Previously issued certificate", status: "RELEASED", releasedByDoctorId: doctor.doctor.id, releasedAt: new Date(),
      documentStoragePath: oldFile, documentFileName: "legacy-certificate.pdf", documentMimeType: "application/pdf",
      documentFileSize: BigInt(pdf.length), documentIssuedDate: new Date("2026-10-29"),
    } });
    await prisma.medicalCertificateVersion.create({ data: {
      requestId: oldRequest.id, certificateNumber: `MC-LEGACY-${tag}`, verificationTokenHash: createHash("sha256").update(token).digest("hex"),
      snapshot: { patientName: "Records Online", dateOfBirth: "1991-02-03", consultationDate: "2026-10-29", doctorName: "Records Doctor",
        licenseNumber: doctor.doctor.licenseNumber, purpose: oldRequest.purpose, ...draft, issueDate: "2026-10-29",
        signature: [[[30, 40], [90, 80], [130, 40]]], restPeriod: originalRestPeriod },
      documentStoragePath: oldFile, generatedByDoctorId: doctor.doctor.id,
    } });
    const before = await sideEffectCounts();
    const original = await api(`/certificates/verify/${token}`);
    assert.equal(original.status, 200);
    const attached = await api(`/doctor/certificates/from-request/${oldRequest.id}`, { headers: doctorHeaders, method: "POST" });
    assert.equal(attached.status, 201, JSON.stringify(attached.body));
    certificateIds.add(attached.body.certificateId);
    assert.deepEqual(await sideEffectCounts(), before);
    const editor = await api(`/doctor/certificates/${attached.body.certificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.status, "ISSUED");
    assert.equal(editor.body.context.canEdit, false);
    assert.equal(editor.body.versions.length, 1);
    assert.equal(editor.body.context.patientAddress, "", "A historical issued copy must not acquire the patient's current address");
    assert.deepEqual(editor.body.draft.restPeriod, originalRestPeriod);
    assert.deepEqual((await api(`/doctor/certificates/${attached.body.certificateId}/document`, { headers: doctorHeaders })).body, pdf);
    assert.deepEqual((await api(`/certificates/verify/${token}`)).body, original.body);
  });

  await check("an older uploaded PDF without generated versions still releases through its legacy endpoint", async () => {
    const legacyPath = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
    const pdf = Buffer.from("%PDF-1.4\nPreserved legacy uploaded certificate\n%%EOF");
    await fs.writeFile(legacyPath, pdf, { flag: "wx" }); fixturePaths.add(legacyPath);
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Legacy upload compatibility",
      status: "READY_FOR_RELEASE", documentStoragePath: legacyPath, documentFileName: "old-upload.pdf", documentMimeType: "application/pdf",
      documentFileSize: BigInt(pdf.length), documentIssuedDate: new Date("2026-10-29"), paymentRecord: { create: {
        doctorServicePriceRuleId: price.id, subtotal: 150, amountDue: 150, amountPaid: 150, method: "CASH", status: "VERIFIED",
        isPosted: true, verifiedAt: new Date(), verifiedById: secretary.id,
      } },
    } });
    const attached = await api(`/doctor/certificates/from-request/${request.id}`, { headers: doctorHeaders, method: "POST" });
    assert.equal(attached.status, 201, JSON.stringify(attached.body));
    certificateIds.add(attached.body.certificateId);
    assert.equal(await prisma.medicalCertificateVersion.count({ where: { certificateId: attached.body.certificateId } }), 0);
    const released = await api(`/doctor/medical-requests/${request.id}/release`, { headers: doctorHeaders, method: "PATCH" });
    assert.equal(released.status, 200, JSON.stringify(released.body));
    assert.equal((await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: attached.body.certificateId } })).status, "ISSUED");
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id } })).status, "RELEASED");
    assert.deepEqual((await api(`/doctor/certificates/${attached.body.certificateId}/document`, { headers: doctorHeaders })).body, pdf);
  });

  await check("finishing a custom certificate stores the formatted body and the prepared PDF", async () => {
    const result = await api(`/doctor/certificates/${customCertificateId}/finalize`, {
      headers: doctorHeaders, method: "POST",
      body: { draft: { template: CUSTOM_CERTIFICATE_TEMPLATE, body: customBody }, revision: customRevision, confirmed: true },
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const version = await prisma.medicalCertificateVersion.findFirstOrThrow({
      where: { certificateId: customCertificateId }, include: { request: true },
    });
    assert.deepEqual(version.snapshot.body, customBody);
    assert.equal(version.snapshot.statement, certificateBodyText(customBody));
    assert.deepEqual(version.request.certificateDraft.body, customBody);
    const document = await api(`/doctor/certificates/${customCertificateId}/document`, { headers: doctorHeaders });
    assert.equal(document.status, 200);
    assert.match(pdfText(document.body), /Personal certificate heading/u);
    assert.doesNotMatch(pdfText(document.body), /To Whom It May Concern|FINDINGS AND DIAGNOSIS/u);
  });

  await check("a saved draft can switch layouts without changing its patient, dates, or billing", async () => {
    const created = await create(input(online.patient.id, { appointmentId: completed.id }));
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const url = `/doctor/certificates/${created.body.certificateId}`;
    const validUntil = "2026-12-01";
    const signature = [[[1, 1], [12, 12]]];
    const saved = await api(url, {
      headers: doctorHeaders, method: "PUT",
      body: { draft: { ...draft, restPeriod: durationRest, validUntil, signature }, revision: 0 },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.context.canChangeLayout, true);
    const before = await sideEffectCounts();
    const change = (body, headers = doctorHeaders) => api(`${url}/layout`, { headers, method: "PATCH", body });
    const toBlank = { template: CUSTOM_CERTIFICATE_TEMPLATE, revision: saved.body.revision };
    assert.equal((await change(toBlank, foreignHeaders)).status, 404);
    assert.equal((await change(toBlank, secretaryHeaders)).status, 403);
    assert.equal((await change({ revision: toBlank.revision })).status, 400);
    assert.equal((await change({ ...toBlank, revision: 0 })).status, 409);

    const blank = await change(toBlank);
    assert.equal(blank.status, 200, JSON.stringify(blank.body));
    assert.deepEqual(blank.body.context, saved.body.context);
    assert.equal(blank.body.revision, toBlank.revision + 1);
    assert.equal(blank.body.draft.template, CUSTOM_CERTIFICATE_TEMPLATE);
    assert.deepEqual(blank.body.draft.body, createEmptyCertificateBody());
    assert.equal(blank.body.draft.statement, "");
    assert.equal(blank.body.draft.recommendations, "");
    assert.equal(blank.body.draft.restPeriod, undefined);
    assert.equal(blank.body.draft.validUntil, validUntil);
    assert.deepEqual(blank.body.draft.signature, signature);

    const composed = await api(url, {
      headers: doctorHeaders, method: "PUT",
      body: { draft: { ...blank.body.draft, body: customBody }, revision: blank.body.revision },
    });
    assert.equal(composed.status, 200, JSON.stringify(composed.body));
    const noChange = await change({ template: CUSTOM_CERTIFICATE_TEMPLATE, revision: composed.body.revision });
    assert.equal(noChange.status, 200);
    assert.equal(noChange.body.revision, composed.body.revision);
    assert.deepEqual(noChange.body.draft.body, customBody);
    const predefined = await change({ template: PREDEFINED_CERTIFICATE_TEMPLATE, revision: composed.body.revision });
    assert.equal(predefined.status, 200, JSON.stringify(predefined.body));
    assert.equal(predefined.body.draft.template, PREDEFINED_CERTIFICATE_TEMPLATE);
    assert.equal(predefined.body.draft.body, undefined);
    assert.equal(predefined.body.draft.statement, "");
    assert.equal(predefined.body.draft.validUntil, validUntil);
    assert.equal(predefined.body.revision, composed.body.revision + 1);
    assert.deepEqual(await sideEffectCounts(), before);

    for (const id of [customCertificateId, ownCertificateId]) {
      const lockedUrl = `/doctor/certificates/${id}`;
      const locked = await api(lockedUrl, { headers: doctorHeaders });
      assert.equal(locked.body.context.canChangeLayout, false);
      const lockedChange = await api(`${lockedUrl}/layout`, {
        headers: doctorHeaders, method: "PATCH",
        body: { template: PREDEFINED_CERTIFICATE_TEMPLATE, revision: locked.body.revision },
      });
      assert.equal(lockedChange.status, 409);
    }

    const expired = await prisma.medicalCertificate.create({ data: {
      doctorId: doctor.doctor.id, patientId: online.patient.id, purpose: "Legacy draft with expired validity",
      draft: { ...draft, issueDate: "2026-10-01", validUntil: "2026-10-02" },
    } });
    certificateIds.add(expired.id);
    const expiredChange = await api(`/doctor/certificates/${expired.id}/layout`, {
      headers: doctorHeaders, method: "PATCH", body: { template: CUSTOM_CERTIFICATE_TEMPLATE, revision: expired.revision },
    });
    assert.equal(expiredChange.status, 409);
    assert.match(expiredChange.body.message, /validity date has passed/u);
    assert.deepEqual(await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: expired.id } }), expired);
  });

  await check("switching a linked certificate draft synchronizes the request without changing its workflow", async () => {
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE",
      purpose: "Switch certificate template", status: "PENDING", certificateDraft: draft, certificateRevision: 4,
      paymentRecord: { create: {
        doctorServicePriceRuleId: price.id, subtotal: 150, amountDue: 150, method: "CASH", status: "UNPAID", isPosted: false,
      } },
    }, include: { paymentRecord: true } });
    const attached = await api(`/doctor/certificates/from-request/${request.id}`, {
      headers: doctorHeaders, method: "POST",
    });
    assert.equal(attached.status, 201, JSON.stringify(attached.body));
    certificateIds.add(attached.body.certificateId);
    const change = await api(`/doctor/certificates/${attached.body.certificateId}/layout`, {
      headers: doctorHeaders, method: "PATCH", body: { template: CUSTOM_CERTIFICATE_TEMPLATE, revision: 4 },
    });
    assert.equal(change.status, 200, JSON.stringify(change.body));
    const after = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: request.id }, include: { paymentRecord: true } });
    assert.deepEqual(after.certificateDraft, change.body.draft);
    assert.equal(after.certificateRevision, change.body.revision);
    for (const key of Object.keys(request).filter((key) => !["certificateDraft", "certificateRevision", "updatedAt"].includes(key))) {
      assert.deepEqual(after[key], request[key], `The linked request's ${key} must remain unchanged`);
    }
  });

  await check("a new patient request can use the blank layout", async () => {
    const request = await prisma.medicalRequest.create({ data: {
      patientId: online.patient.id, doctorId: doctor.doctor.id, requestType: "MEDICAL_CERTIFICATE",
      purpose: "Custom certificate requested by patient", status: "IN_REVIEW",
    } });
    async function listedRequest() {
      const response = await api("/doctor/medical-requests", { headers: doctorHeaders });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return response.body.requests.find(({ id }) => id === request.id);
    }
    assert.equal((await listedRequest()).hasSavedCertificate, false);
    const result = await api(`/doctor/certificates/from-request/${request.id}`, {
      headers: doctorHeaders, method: "POST", body: { template: CUSTOM_CERTIFICATE_TEMPLATE },
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    certificateIds.add(result.body.certificateId);
    const editor = await api(`/doctor/certificates/${result.body.certificateId}`, { headers: doctorHeaders });
    assert.equal(editor.body.draft.template, CUSTOM_CERTIFICATE_TEMPLATE);
    assert.deepEqual(editor.body.draft.body, createEmptyCertificateBody());
    const attached = await listedRequest();
    assert.equal(attached.hasSavedCertificate, true);
    assert.equal(Object.hasOwn(attached, "certificateDraft"), false);
  });

  await check("certificate record pagination reaches beyond the first 100 records and keeps search and doctor scope", async () => {
    const purpose = "Pagination verification";
    const fixture = {
      doctorId: doctor.doctor.id,
      patientId: online.patient.id,
      purpose,
      status: "ISSUED",
      createdAt: new Date("2026-10-01"),
    };
    const ids = Array.from({ length: 103 }, () => randomUUID()).sort().reverse();
    await prisma.medicalCertificate.createMany({ data: [
      ...ids.map((id) => ({ ...fixture, id })),
      { ...fixture, doctorId: foreignDoctor.doctor.id },
      { ...fixture, archivedAt: new Date() },
    ] });

    const filters = "?status=ISSUED&search=Pagination";
    const first = await records(doctorHeaders, filters);
    const second = await records(doctorHeaders, `${filters}&page=2`);
    const last = await records(doctorHeaders, `${filters}&page=99`);
    assert.deepEqual(first.pagination, { page: 1, pageSize: 10, total: 103, totalPages: 11 });
    assert.deepEqual(first.certificates.map(({ id }) => id), ids.slice(0, 10));
    assert.deepEqual(second.certificates.map(({ id }) => id), ids.slice(10, 20));
    assert.deepEqual(last.pagination, { ...first.pagination, page: 11 });
    assert.deepEqual(last.certificates.map(({ id }) => id), ids.slice(100));
    assert.deepEqual(first.counts, (await records(doctorHeaders)).counts);
    assert.equal((await records(foreignHeaders, filters)).pagination.total, 1);
    assert.deepEqual((await records(doctorHeaders, "?status=ARCHIVED&search=Pagination&pageSize=1")).pagination,
      { page: 1, pageSize: 1, total: 1, totalPages: 1 });
    const empty = await records(doctorHeaders, "?status=ISSUED&search=NoMatch&page=8");
    assert.deepEqual(empty.certificates, []);
    assert.deepEqual(empty.pagination, { page: 1, pageSize: 10, total: 0, totalPages: 0 });
    assert.deepEqual(empty.counts, first.counts);
  });

  console.log(`${checks} medical certificate record checks passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  const versions = await prisma.medicalCertificateVersion.findMany({
    where: { certificateId: { in: [...certificateIds] } }, select: { documentStoragePath: true },
  }).catch(() => []);
  for (const version of versions) await deleteMedicalRequestDocument(version.documentStoragePath);
  for (const storagePath of fixturePaths) await deleteMedicalRequestDocument(storagePath);
  mock.timers.reset();
  await prisma.$disconnect();
}

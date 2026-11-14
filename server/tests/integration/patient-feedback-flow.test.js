import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { getSessionVersion } from "../../src/services/authService.js";

assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/u);
const tag = randomUUID().slice(0, 8);
let server, baseUrl, checks = 0;
const check = async (label, action) => { await action(); checks++; console.log(`PASS ${label}`); };
async function account(code, name, doctor) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = code === "PATIENT" ? { patient: { create: { firstName: "Feedback", lastName: name, contactNumber: `PAT-${tag}-${name}`,
    dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional address" } } }
    : code === "DOCTOR" ? { doctor: { create: { firstName: "Feedback", lastName: name, contactNumber: `DOC-${tag}-${name}`,
      licenseNumber: `PRC-${tag}-${name}`, specialization: "Internal Medicine" } } }
      : code === "DOCTOR_SECRETARY" ? { doctorSecretary: { create: { firstName: "Feedback", lastName: name,
        contactNumber: `SEC-${tag}-${name}`, employeeNumber: `EMP-${tag}-${name}`, assignedDoctorId: doctor.doctor.id } } } : {};
  const user = await prisma.user.create({ data: { roleId: role.id, email: `feedback-${name}-${tag}@eopd.test`,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { doctor: true, patient: true } });
  const token = jwt.sign({ role: code, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET, { subject: user.id, expiresIn: "1h" });
  return { ...user, headers: { Authorization: `Bearer ${token}` } };
}
async function request(user, method = "GET", endpoint = "/patient/feedback", data) {
  const response = await fetch(`${baseUrl}${endpoint}`, { method, headers: { ...user?.headers, "Content-Type": "application/json" },
    ...(data ? { body: JSON.stringify(data) } : {}) });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

try {
  await ensureSystemRoles();
  const doctor = await account("DOCTOR", "Doctor");
  const secretary = await account("DOCTOR_SECRETARY", "Secretary", doctor);
  const patient = await account("PATIENT", "Patient");
  const other = await account("PATIENT", "Other");
  const admin = await account("ADMIN", "Admin");
  let serial = 0;
  async function visit(actor = patient, options = {}) {
    serial++;
    const { payment = {}, ...fields } = options;
    return prisma.appointment.create({ data: { patientId: actor.patient.id, doctorId: doctor.doctor.id,
      appointmentDate: new Date(`2027-01-${String(serial).padStart(2, "0")}`), startTime: "08:00", endTime: "08:15",
      status: "COMPLETED", completedAt: new Date(), source: "ONLINE", bookedById: actor.id, bookingPath: "APPOINTMENT", ...fields,
      paymentRecord: { create: { subtotal: 200, amountDue: 200, amountPaid: 200, method: "CASH",
        status: "VERIFIED", isPosted: true, verifiedAt: new Date(), ...payment } },
    }, include: { paymentRecord: true } });
  }
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  let appointment, saved;
  await check("feedback requires the patient role and a completed, fully settled online visit", async () => {
    assert.equal((await request(null)).status, 401);
    assert.equal((await request(doctor)).status, 403);
    assert.equal((await request(secretary)).status, 403);
    assert.equal((await request(patient)).data.invitation, null);
    for (const options of [
      { status: "IN_CONSULTATION", completedAt: null }, { source: "WALK_IN" },
      { payment: { status: "UNPAID", amountPaid: 0, verifiedAt: null } },
      { payment: { status: "PENDING_VERIFICATION" } }, { payment: { status: "REFUNDED" } },
      { payment: { isPosted: false } }, { payment: { amountPaid: 100 } },
      { payment: { verifiedAt: null } },
    ]) {
      const invalid = await visit(patient, options);
      assert.equal((await request(patient, "POST", "/patient/feedback", { appointmentId: invalid.id, rating: 5 })).status, 409);
    }
    assert.equal((await request(patient)).data.eligibleVisits.length, 0);
    appointment = await visit(patient, { payment: { amountPaid: 0, status: "UNPAID", verifiedAt: null } });
    const payment = await request(secretary, "POST", `/doctor/appointments/${appointment.id}/payment`, {
      subtotal: 200, totalDiscount: 0, amountPaid: 200, method: "CASH", lineItems: [],
    });
    assert.equal(payment.status, 201, JSON.stringify(payment.data));
    assert.equal((await request(patient)).data.invitation.id, appointment.id);
    assert.equal((await request(other, "POST", "/patient/feedback", { appointmentId: appointment.id, rating: 5 })).status, 409);
  });
  await check("Later persists and only a later completed consultation creates a new automatic invitation", async () => {
    assert.equal((await request(patient, "POST", "/patient/feedback/dismiss", { appointmentId: appointment.id })).status, 200);
    const skipped = (await request(patient)).data;
    assert.equal(skipped.invitation, null);
    assert.ok(skipped.eligibleVisits.some(row => row.id === appointment.id), "Manual feedback remains available.");
    assert.equal((await request(patient)).data.invitation, null, "Reload must preserve Later.");
    appointment = await visit(patient, { bookingPath: "SCHEDULE", diagnosis: null,
      payment: { subtotal: 200, totalDiscount: 200, amountDue: 0, amountPaid: 0, method: "FULL_DISCOUNT" } });
    assert.equal((await request(patient)).data.invitation.id, appointment.id);
    assert.equal((await request(patient)).data.invitation.bookingPath, "SCHEDULE");
  });
  await check("ratings and comments are validated and concurrent retries create one immutable response", async () => {
    for (const input of [{ rating: 0 }, { rating: 6 }, { rating: 1.5 }, { rating: 5, comment: "x".repeat(1001) }, { rating: 5, patientId: other.patient.id }]) {
      assert.equal((await request(patient, "POST", "/patient/feedback", { appointmentId: appointment.id, ...input })).status, 400);
    }
    const input = { appointmentId: appointment.id, rating: 1, comment: "Booking was confusing." };
    const results = await Promise.all([request(patient, "POST", "/patient/feedback", input), request(patient, "POST", "/patient/feedback", input)]);
    assert.ok(results.every(result => [200, 409].includes(result.status)));
    assert.equal(await prisma.patientFeedback.count({ where: { submittedById: patient.id } }), 1);
    saved = await prisma.patientFeedback.findUniqueOrThrow({ where: { submittedById: patient.id } });
    assert.equal(saved.status, "PENDING_REVIEW");
    assert.equal(saved.publicationConsent, false, "The historical choice stays false and must not gate publication.");
    const repeated = await request(patient, "POST", "/patient/feedback", { appointmentId: appointment.id, rating: 5 });
    assert.equal(repeated.data.feedback.rating, 1);
    assert.equal("publicationConsent" in repeated.data.feedback, false);
    await visit(patient);
    assert.equal((await request(patient)).data.submitted, true);
    assert.equal((await request(patient)).data.invitation, null);
    assert.equal((await request(null, "GET", "/feedback")).data.summary.count, 0);
  });
  await check("authorized administrators can publish legacy false-consent feedback with no internal note", async () => {
    assert.equal((await request(patient, "GET", "/admin/feedback")).status, 403);
    assert.equal((await request(secretary, "PATCH", `/admin/feedback/${saved.id}`, { status: "PUBLISHED", revision: 0 })).status, 403);
    const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "MANAGE_PATIENT_FEEDBACK" } });
    await prisma.rolePermission.delete({ where: { roleId_permissionId: { roleId: admin.roleId, permissionId: permission.id } } });
    assert.equal((await request(admin, "GET", "/admin/feedback")).status, 403);
    await prisma.rolePermission.create({ data: { roleId: admin.roleId, permissionId: permission.id } });
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "PUBLISHED", rating: 5, revision: 0 })).status, 400);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "REVIEWED_PRIVATE", revision: 0 })).status, 200);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "PUBLISHED", revision: 1 })).status, 200);
    const published = await prisma.patientFeedback.findUniqueOrThrow({ where: { id: saved.id } });
    assert.equal(published.publicationConsent, false);
    assert.equal(published.moderationNote, null);
    const publicResult = await request(null, "GET", "/feedback");
    assert.equal(publicResult.data.summary.average, 1, "Low ratings must be publishable.");
    assert.equal(publicResult.data.summary.count, 1);
    assert.deepEqual(Object.keys(publicResult.data.reviews[0]).sort(), ["comment", "id", "rating", "submittedMonth"]);
    assert.match(publicResult.headers.get("cache-control"), /no-store/);
    const adminResult = await request(admin, "GET", "/admin/feedback?rating=1&bookingPath=SCHEDULE&status=PUBLISHED");
    assert.equal(adminResult.data.feedback.length, 1);
    assert.equal(adminResult.data.summary.average, 1);
    assert.equal("publicationConsent" in adminResult.data.feedback[0], false);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "HIDDEN", moderationNote: "Test", revision: 0 })).status, 409);
  });
  await check("admin hiding accepts an empty note and removes the review while feedback stays submitted", async () => {
    assert.equal((await request(patient, "DELETE", "/patient/feedback/publication")).status, 404);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "HIDDEN", moderationNote: "", revision: 2 })).status, 200);
    assert.equal((await request(null, "GET", "/feedback")).data.summary.count, 0);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "PUBLISHED", revision: 1 })).status, 409);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${saved.id}`, { status: "PUBLISHED", revision: 2 })).status, 409);
    assert.equal((await request(patient)).data.submitted, true);
    const audits = await prisma.auditTrail.findMany({ where: { entityId: saved.id } });
    assert.ok(audits.some(row => row.action === "PATIENT_FEEDBACK_MODERATED"));
    assert.equal(JSON.stringify(audits).includes("Booking was confusing."), false);
  });
  await check("star-only feedback has no patient consent field and can be published after admin review", async () => {
    const another = await visit(other);
    const result = await request(other, "POST", "/patient/feedback", { appointmentId: another.id, rating: 4, publicationConsent: false });
    assert.equal(result.status, 200);
    assert.equal(result.data.feedback.comment, null);
    assert.equal("publicationConsent" in result.data.feedback, false);
    assert.equal((await request(null, "GET", "/feedback")).data.reviews.length, 0);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${result.data.feedback.id}`, { status: "PUBLISHED", revision: 0 })).status, 200);
    assert.equal((await request(null, "GET", "/feedback")).data.reviews[0].comment, null);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${result.data.feedback.id}`, { status: "HIDDEN", revision: 1 })).status, 200);
  });
  await check("pre-release consultations remain manually eligible without triggering a launch backlog", async () => {
    const historic = await account("PATIENT", "Historic");
    const old = await visit(historic, { completedAt: new Date("2020-01-01"), payment: { verifiedAt: new Date("2020-01-01") } });
    const state = (await request(historic)).data;
    assert.equal(state.invitation, null);
    assert.equal(state.eligibleVisits[0].id, old.id);
  });
  await check("newly recorded hospital payment invites feedback even when consultation completion predates release", async () => {
    const laterCash = await account("PATIENT", "LaterCash");
    const old = await visit(laterCash, { completedAt: new Date("2020-01-01"), payment: { status: "UNPAID", amountPaid: 0, verifiedAt: null } });
    assert.equal((await request(laterCash)).data.invitation, null);
    const paid = await request(secretary, "POST", `/doctor/appointments/${old.id}/payment`, {
      subtotal: 200, totalDiscount: 0, amountPaid: 200, method: "CASH", lineItems: [],
    });
    assert.equal(paid.status, 201, JSON.stringify(paid.data));
    assert.equal((await request(laterCash)).data.invitation.id, old.id);
    assert.equal((await request(laterCash, "POST", "/patient/feedback/dismiss", { appointmentId: old.id })).status, 200);
    assert.equal((await request(laterCash)).data.invitation, null, "Later must still suppress the paid visit across reloads.");
    const earlier = await visit(laterCash, { completedAt: new Date("2020-01-02"), payment: { status: "UNPAID", amountPaid: 0, verifiedAt: null } });
    assert.equal((await request(secretary, "POST", `/doctor/appointments/${earlier.id}/payment`, {
      subtotal: 200, totalDiscount: 0, amountPaid: 200, method: "CASH", lineItems: [],
    })).status, 201);
    assert.equal((await request(laterCash)).data.invitation, null, "After Later, paying another earlier visit must still wait for the next completed consultation.");
  });
  await check("record linking cannot create a second response or expose another account's private response", async () => {
    const linked = await account("PATIENT", "Linked");
    await prisma.patientRecordAccess.create({ data: { userId: linked.id, patientId: patient.patient.id, verifiedById: admin.id } });
    const state = (await request(linked)).data;
    assert.equal(state.submitted, true);
    assert.equal(state.feedback, null);
    assert.equal(state.invitation, null);
    const another = await visit(linked);
    assert.equal((await request(linked, "POST", "/patient/feedback", { appointmentId: another.id, rating: 5 })).status, 409);
  });
  await check("simultaneous moderation preserves revision checks without requiring an internal note", async () => {
    const racing = await account("PATIENT", "Racing");
    const another = await visit(racing);
    const submitted = await request(racing, "POST", "/patient/feedback", { appointmentId: another.id, rating: 3 });
    assert.equal(submitted.status, 200);
    const id = submitted.data.feedback.id;
    const outcomes = await Promise.all([
      request(admin, "PATCH", `/admin/feedback/${id}`, { status: "PUBLISHED", revision: 0 }),
      request(admin, "PATCH", `/admin/feedback/${id}`, { status: "REVIEWED_PRIVATE", revision: 0 }),
    ]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
    const row = await prisma.patientFeedback.findUniqueOrThrow({ where: { id } });
    assert.equal(row.publicationConsent, false);
    assert.equal(row.revision, 1);
    assert.equal((await request(admin, "PATCH", `/admin/feedback/${id}`, { status: "HIDDEN", revision: row.revision })).status, 200);
    assert.equal((await request(null, "GET", "/feedback")).data.summary.count, 0);
  });
  await check("database constraints and migration rollback preserve clinical and payment records", async () => {
    await assert.rejects(prisma.patientFeedback.create({ data: { submittedById: patient.id, patientId: patient.patient.id, appointmentId: appointment.id, rating: 3 } }));
    const database = new pg.Client({ connectionString: env.DATABASE_URL });
    await database.connect();
    try {
      const appointments = await prisma.appointment.count();
      const payments = await prisma.paymentRecord.count();
      const migration = new URL("../../prisma/migrations/20261114160000_patient_feedback/", import.meta.url);
      const utcMigration = new URL("../../prisma/migrations/20261114163000_patient_feedback_utc_defaults/", import.meta.url);
      const publicationMigration = new URL("../../prisma/migrations/20261114170000_patient_feedback_publication_policy/", import.meta.url);
      await prisma.patientFeedback.update({ where: { id: saved.id }, data: { status: "PUBLISHED" } });
      const responses = await prisma.patientFeedback.count();
      await database.query(await readFile(new URL("rollback.sql", publicationMigration), "utf8"));
      assert.equal(await prisma.patientFeedback.count(), responses, "Publication rollback must retain feedback.");
      const preserved = await prisma.patientFeedback.findUniqueOrThrow({ where: { id: saved.id } });
      assert.equal(preserved.status, "HIDDEN");
      assert.equal(preserved.rating, 1);
      assert.equal(preserved.comment, "Booking was confusing.");
      await database.query(await readFile(new URL("rollback.sql", utcMigration), "utf8"));
      await database.query(await readFile(new URL("rollback.sql", migration), "utf8"));
      assert.equal(await prisma.appointment.count(), appointments);
      assert.equal(await prisma.paymentRecord.count(), payments);
      await database.query(await readFile(new URL("migration.sql", migration), "utf8"));
      await database.query(await readFile(new URL("migration.sql", utcMigration), "utf8"));
      await database.query(await readFile(new URL("migration.sql", publicationMigration), "utf8"));
      assert.equal(await prisma.patientFeedback.count(), 0);
      const policy = await prisma.patientFeedbackPolicy.findUniqueOrThrow({ where: { id: 1 } });
      assert.ok(Math.abs(policy.activatedAt.getTime() - Date.now()) < 60000, "Feature activation must use UTC regardless of the database timezone.");
    } finally { await database.end(); }
  });
  console.log(`${checks} patient feedback lifecycle checks passed.`);
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
}

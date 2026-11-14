import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { deleteMedicalRequestDocument } from "../../src/services/documentStorageService.js";
import { createDoctorConcern, updateDoctorConcern } from "../../src/services/doctorConcernService.js";

assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-03T12:00:00+08:00") });
const tag = randomUUID().slice(0, 8);
const certificateIds = new Set();
const reportPaths = new Set();
let server, origin, checks = 0;
const check = async (label, action) => { mock.timers.tick(61000); await action(); checks++; console.log(`PASS ${label}`); };
async function user(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `pwa-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile },
    include: { doctor: true, doctorSecretary: true, opdStaff: true, patient: true, role: true } });
}
function auth(account) { return { "Content-Type": "application/json", Authorization: `Bearer ${jwt.sign({
  role: account.role.code, sessionVersion: getSessionVersion(account.passwordHash),
}, env.JWT_SECRET, { subject: account.id, expiresIn: "24h" })}` }; }
async function api(account, path, body) {
  const response = await fetch(`${origin}/api/pwa${path}`, { method: "POST", headers: account ? auth(account) : { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function prepare(account) {
  const response = await api(account, "/bootstrap", { deviceId: randomUUID() });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}
function action(url, method, data, baseVersion, extra = {}) {
  return { id: randomUUID(), url, method, data, createdAt: new Date().toISOString(), ...(baseVersion ? { baseVersion } : {}), ...extra };
}
async function replay(account, prepared, command) {
  const response = await api(account, "/actions", { grantToken: prepared.grant.token, action: command });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
}
try {
  await ensureSystemRoles();
  const doctors = [];
  for (const label of ["One", "Two"]) {
    const doctor = await user("DOCTOR", label, { doctor: { create: { firstName: "Test", lastName: label,
      contactNumber: `DOC-${tag}-${label}`, licenseNumber: `PRC-${tag}-${label}`, specialization: "General Medicine", roomNumber: "101" } } });
    await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "OPD_SCHEDULE_CONSULTATION", name: "By schedule consultation", amount: 200, createdById: doctor.id, updatedById: doctor.id } });
    doctors.push(doctor);
    await prisma.doctorSchedule.create({ data: { doctorId: doctor.doctor.id, createdById: doctor.id,
      dayOfWeek: "TUESDAY", startTime: "08:00", endTime: "23:59", patientBookingOpensAt: "00:00",
      bookingMethod: "SCHEDULE", effectiveFrom: new Date("2026-11-01"), slotDurationMinutes: 30 } });
  }
  const secretary = await user("DOCTOR_SECRETARY", "Secretary", { doctorSecretary: { create: { firstName: "Test", lastName: "Secretary",
    contactNumber: "09991234567", employeeNumber: `SEC-${tag}`, assignedDoctorId: doctors[0].doctor.id } } });
  const staff = await user("OPD_STAFF", "Staff", { opdStaff: { create: { firstName: "Test", lastName: "Staff", contactNumber: "09991234568", employeeNumber: `STAFF-${tag}`, position: "OPD Staff" } } });
  const patient = await user("PATIENT", "Patient", { patient: { create: { firstName: "Test", lastName: "Patient", contactNumber: "09991234569", addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } } });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  await check("bootstrap requires authentication and a personnel role", async () => {
    assert.equal((await api(null, "/bootstrap", { deviceId: randomUUID() })).status, 401);
    assert.equal((await api(patient, "/bootstrap", { deviceId: randomUUID() })).status, 403);
  });
  const staffPrepared = await prepare(staff);
  const secretaryPrepared = await prepare(secretary);
  const doctorPrepared = await prepare(doctors[0]);
  await check("all three personnel snapshots prepare with scoped clinic data", async () => {
    assert.equal(staffPrepared.snapshot.doctors.length, 2);
    assert.deepEqual(secretaryPrepared.snapshot.doctors.map(d => d.id), [doctors[0].doctor.id]);
    assert.deepEqual(doctorPrepared.snapshot.doctors.map(d => d.id), [doctors[0].doctor.id]);
    assert.equal(doctorPrepared.grant.role, "DOCTOR");
    assert.ok(doctorPrepared.snapshot.responses.some(r => r.url === "/doctor/certificates/patients"));
    assert.equal(secretaryPrepared.snapshot.responses.some(r => r.url === "/doctor/walk-in-patients"), false);
  });
  await check("secretary concerns bootstrap, create, edit and remove with one receipt per action", async () => {
    const seeded = await createDoctorConcern({ actorUserId: secretary.id }, { label: "Headache" });
    const prepared = await prepare(secretary);
    assert.deepEqual(prepared.snapshot.responses.find(row => row.url === "/doctor/managed-concerns").data.concerns, [seeded]);
    assert.equal(prepared.snapshot.versions[`concern:${seeded.id}`], seeded.updatedAt);
    assert.equal(staffPrepared.snapshot.responses.some(row => row.url === "/doctor/managed-concerns"), false);
    assert.equal(doctorPrepared.snapshot.responses.some(row => row.url === "/doctor/managed-concerns"), false);

    const localConcern = randomUUID();
    const create = action("/doctor/managed-concerns", "POST", { label: "Follow-up" }, undefined,
      { localId: localConcern, localIds: { concernId: localConcern } });
    const created = await replay(secretary, prepared, create);
    assert.equal(created.status, "applied", JSON.stringify(created));
    const concernId = created.mapping[localConcern];
    assert.ok(concernId);
    const key = `concern:${concernId}`;
    assert.equal(created.versions[key], created.response.data.concern.updatedAt);
    assert.deepEqual(await replay(secretary, prepared, create), created);
    assert.equal(await prisma.doctorConcernOption.count({ where: { doctorId: doctors[0].doctor.id, label: "Follow-up" } }), 1);

    const edit = action(`/doctor/managed-concerns/${concernId}`, "PUT", { label: "General consultation" },
      created.versions[key], { dependsOn: [create.id] });
    const edited = await replay(secretary, prepared, edit);
    assert.equal(edited.status, "applied", JSON.stringify(edited));
    assert.equal(edited.response.data.concern.label, "General consultation");
    const remove = action(`/doctor/managed-concerns/${concernId}`, "DELETE", {}, edited.versions[key], { dependsOn: [edit.id] });
    assert.equal((await replay(secretary, prepared, remove)).status, "applied");
    assert.equal((await prisma.doctorConcernOption.findUniqueOrThrow({ where: { id: concernId } })).isActive, false);

    await updateDoctorConcern({ actorUserId: secretary.id }, seeded.id, { label: "Changed on another device" });
    const stale = action(`/doctor/managed-concerns/${seeded.id}`, "PUT", { label: "Saved offline wording" },
      prepared.snapshot.versions[`concern:${seeded.id}`]);
    const conflict = await replay(secretary, prepared, stale);
    assert.equal(conflict.status, "conflict");
    assert.equal((await prisma.doctorConcernOption.findUniqueOrThrow({ where: { id: seeded.id } })).label, "Changed on another device");
    assert.deepEqual(await replay(secretary, prepared, stale), conflict);

    const forbidden = action("/doctor/managed-concerns", "POST", { label: "Unauthorized" });
    assert.equal((await api(staff, "/actions", { grantToken: staffPrepared.grant.token, action: forbidden })).status, 403);
    assert.equal((await api(doctors[0], "/actions", { grantToken: doctorPrepared.grant.token, action: forbidden })).status, 403);
  });
  await check("offline report requests generate downloadable files once", async () => {
    const filters = { dateFrom: "2026-11-03", dateTo: "2026-11-03", channel: "CASH" };
    for (const [format, signature] of [["XLSX", "PK"], ["PDF", "%PDF-"]]) {
      const command = action("/staff/reports", "POST", { type: "PAYMENTS", format, ...filters });
      const receipt = await replay(staff, staffPrepared, command);
      assert.equal(receipt.status, "applied", JSON.stringify(receipt));
      const { report } = receipt.response.data;
      const { storagePath } = await prisma.report.findUniqueOrThrow({ where: { id: report.id }, select: { storagePath: true } });
      reportPaths.add(storagePath);
      assert.equal(report.status, "READY");
      assert.deepEqual(report.filters, filters);
      assert.deepEqual(await replay(staff, staffPrepared, command), receipt);
      const response = await fetch(`${origin}/api/staff/reports/${report.id}/download`, { headers: auth(staff) });
      assert.equal(response.status, 200);
      assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, signature.length).toString(), signature);
    }
    assert.equal(await prisma.report.count({ where: { generatedById: staff.id } }), 2);
  });
  const localAppointment = randomUUID(), localPatient = randomUUID(), localQueue = randomUUID();
  const registration = action("/staff/walk-ins", "POST", { doctorId: doctors[0].doctor.id,
    newPatient: { firstName: "Offline", middleName: "Saved", lastName: "Patient", contactNumber: "09998887777",
      gender: "Female", addressLine: "Private test address", dateOfBirth: "1991-02-03" }, appointmentDate: "2026-11-03",
    bookingPath: "SCHEDULE", reasonForVisit: "Routine checkup" }, undefined,
  { localIds: { appointmentId: localAppointment, patientId: localPatient, queueId: localQueue } });
  let registered;
  await check("registration and its durable receipt commit once, returning local identifier mappings", async () => {
    registered = await replay(staff, staffPrepared, registration);
    assert.equal(registered.status, "applied", JSON.stringify(registered));
    assert.ok(registered.mapping[localAppointment]); assert.ok(registered.mapping[localPatient]); assert.ok(registered.mapping[localQueue]);
    const before = { patients: await prisma.patient.count(), appointments: await prisma.appointment.count(), notices: await prisma.notification.count() };
    assert.deepEqual(await replay(staff, staffPrepared, registration), registered);
    assert.deepEqual({ patients: await prisma.patient.count(), appointments: await prisma.appointment.count(), notices: await prisma.notification.count() }, before);
    const tampered = await api(staff, "/actions", { grantToken: staffPrepared.grant.token, action: { ...registration, data: { ...registration.data, reasonForVisit: "Different payload" } } });
    assert.equal(tampered.status, 409);
  });
  const queueId = registered.mapping[localQueue], appointmentId = registered.mapping[localAppointment];
  await check("a second offline walk-in cannot create a same-day visit during synchronization", async () => {
    const counts = async () => ({ appointments: await prisma.appointment.count(), queues: await prisma.queue.count(),
      priorities: await prisma.priorityRequest.count(), notices: await prisma.notification.count(),
      audits: await prisma.auditTrail.count(), sessions: await prisma.queueSession.findMany({
        select: { id: true, lastIssuedNumber: true, scheduleQueueOrder: true }, orderBy: { id: "asc" },
      }) });
    const before = await counts();
    for (const [account, prepared, url, doctorId] of [
      [staff, staffPrepared, "/staff/walk-ins", doctors[1].doctor.id],
      [secretary, secretaryPrepared, "/doctor/walk-ins", doctors[0].doctor.id],
    ]) {
      const duplicate = action(url, "POST", { doctorId, existingPatientId: registered.mapping[localPatient],
        appointmentDate: "2026-11-03", bookingPath: "SCHEDULE", priorityCategory: "SENIOR_CITIZEN" });
      const receipt = await replay(account, prepared, duplicate);
      assert.equal(receipt.status, "conflict", JSON.stringify(receipt));
      assert.equal(receipt.response.status, 409);
      assert.equal(receipt.response.data.details.code, "PATIENT_DAILY_VISIT_LIMIT");
      assert.deepEqual(await replay(account, prepared, duplicate), receipt);
      assert.deepEqual(await counts(), before, "Rejected replay must preserve the original ticket without new claims or notifications.");
    }
  });
  await check("secretary walk-in priority approval and its receipt replay exactly once", async () => {
    const prepared = await prepare(secretary);
    const localSecretaryAppointment = randomUUID(), localSecretaryQueue = randomUUID(), localSecretaryPriority = randomUUID();
    const command = action("/doctor/walk-ins", "POST", {
      existingPatientId: patient.patient.id, appointmentDate: "2026-11-03",
      bookingPath: "SCHEDULE", priorityCategory: "SENIOR_CITIZEN",
    }, undefined, { localIds: { appointmentId: localSecretaryAppointment, queueId: localSecretaryQueue, priorityRequestId: localSecretaryPriority } });
    const applied = await replay(secretary, prepared, command);
    assert.equal(applied.status, "applied", JSON.stringify(applied));
    const secretaryAppointmentId = applied.mapping[localSecretaryAppointment];
    const secretaryQueueId = applied.mapping[localSecretaryQueue];
    const secretaryPriorityId = applied.mapping[localSecretaryPriority];
    assert.ok(secretaryAppointmentId); assert.ok(secretaryQueueId); assert.ok(secretaryPriorityId);
    const appointment = await prisma.appointment.findUniqueOrThrow({ where: { id: secretaryAppointmentId }, include: { queue: true } });
    assert.equal(appointment.patientId, patient.patient.id);
    assert.equal(appointment.doctorId, doctors[0].doctor.id);
    assert.equal(appointment.status, "IN_QUEUE");
    assert.equal(appointment.queue.id, secretaryQueueId);
    const claim = await prisma.priorityRequest.findUniqueOrThrow({ where: { id: secretaryPriorityId } });
    assert.equal(claim.patientId, patient.patient.id);
    assert.equal(claim.appointmentId, secretaryAppointmentId);
    assert.equal(claim.queueEntryId, secretaryQueueId);
    assert.equal(claim.category, "SENIOR_CITIZEN");
    assert.equal(claim.status, "APPROVED");
    assert.equal(claim.verifiedById, secretary.id);
    assert.equal(claim.verifiedAt.toISOString(), command.createdAt);
    assert.equal(claim.verificationNote, "Verified in person during walk-in registration.");
    const audit = await prisma.auditTrail.findFirst({ where: { actorUserId: secretary.id, action: "PRIORITY_REQUEST_VERIFIED", entityId: secretaryPriorityId } });
    assert.ok(audit, "replayed in-person verification retains its audit");
    assert.equal(audit.newValues.status, "APPROVED");
    assert.equal(audit.newValues.category, "SENIOR_CITIZEN");
    const notice = await prisma.notification.findFirst({ where: { userId: patient.id, appointmentId: secretaryAppointmentId, title: "Priority approved" } });
    assert.ok(notice, "the patient receives the approval notification");
    assert.equal(notice.queueEntryId, secretaryQueueId);
    const counts = async () => ({ patients: await prisma.patient.count(), appointments: await prisma.appointment.count(),
      queues: await prisma.queue.count(), priorities: await prisma.priorityRequest.count(),
      notices: await prisma.notification.count(), audits: await prisma.auditTrail.count(), receipts: await prisma.pwaOfflineAction.count() });
    const beforeReplay = await counts();
    assert.deepEqual(await replay(secretary, prepared, command), applied);
    assert.deepEqual(await counts(), beforeReplay, "the durable receipt must prevent duplicate visits, approvals, notifications and audits");
  });
  let currentSecretary = await prepare(secretary), called;
  await check("a saved priority request can be verified without duplicating it", async () => {
    const localPriority = randomUUID();
    const create = action("/doctor/priority-requests", "POST", { queueEntryId: queueId, category: "PERSON_WITH_DISABILITY" }, undefined, { localIds: { priorityRequestId: localPriority } });
    const created = await replay(secretary, currentSecretary, create);
    assert.equal(created.status, "applied", JSON.stringify(created));
    const priorityId = created.mapping[localPriority];
    assert.ok(priorityId);
    const verify = action(`/doctor/priority-requests/${priorityId}/verify`, "PATCH", { status: "APPROVED", verificationNote: "Verified physical ID at the counter" }, created.versions[`priorityRequest:${priorityId}`], { dependsOn: [create.id] });
    const reviewed = await replay(secretary, currentSecretary, verify);
    assert.equal(reviewed.status, "applied", JSON.stringify(reviewed));
    assert.deepEqual(await replay(secretary, currentSecretary, verify), reviewed);
    assert.equal((await prisma.priorityRequest.findUniqueOrThrow({ where: { id: priorityId } })).status, "APPROVED");
    currentSecretary = await prepare(secretary);
  });
  await check("secretary calls and starts the saved queue through existing validation", async () => {
    const call = action(`/doctor/queues/${queueId}/status`, "PATCH", { status: "CALLED" }, currentSecretary.snapshot.versions[`queue:${queueId}`]);
    called = await replay(secretary, currentSecretary, call);
    assert.equal(called.status, "applied", JSON.stringify(called));
    const serve = action(`/doctor/queues/${queueId}/status`, "PATCH", { status: "SERVING" }, called.versions[`queue:${queueId}`], { dependsOn: [call.id] });
    assert.equal((await replay(secretary, currentSecretary, serve)).status, "applied");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status, "IN_CONSULTATION");
  });
  await check("missing dependency and stale version produce retained conflict receipts without changing the visit", async () => {
    const invalid = action(`/doctor/queues/${queueId}/status`, "PATCH", { status: "CANCELLED" }, "stale", { dependsOn: [randomUUID()] });
    const conflict = await replay(secretary, currentSecretary, invalid);
    assert.equal(conflict.status, "conflict");
    assert.deepEqual(await replay(secretary, currentSecretary, invalid), conflict);
    assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: queueId } })).status, "SERVING");
    const stale = action(`/doctor/queues/${queueId}/status`, "PATCH", { status: "CANCELLED" }, "stale");
    assert.equal((await replay(secretary, currentSecretary, stale)).status, "conflict");
  });
  const latestDoctor = await prepare(doctors[0]);
  await check("only the doctor can finish without diagnosis, with one resulting bill", async () => {
    const finish = action(`/doctor/appointments/${appointmentId}/diagnosis`, "PATCH", { finishConsultation: true }, latestDoctor.snapshot.versions[`appointment:${appointmentId}`]);
    assert.equal((await api(secretary, "/actions", { grantToken: currentSecretary.grant.token, action: finish })).status, 403);
    const result = await replay(doctors[0], latestDoctor, finish);
    assert.equal(result.status, "applied", JSON.stringify(result));
    assert.deepEqual(await replay(doctors[0], latestDoctor, finish), result);
    assert.equal(await prisma.paymentRecord.count({ where: { appointmentId } }), 1);
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status, "COMPLETED");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).diagnosis, null);
    assert.equal(await prisma.auditTrail.count({ where: { action: "APPOINTMENT_DIAGNOSIS_RECORDED", entityId: appointmentId } }), 0);
  });
  await check("cash payment uses the existing bill and is recorded exactly once", async () => {
    const prepared = await prepare(secretary);
    const cash = action(`/doctor/appointments/${appointmentId}/payment`, "POST", { method: "CASH", subtotal: 200, totalDiscount: 0, amountPaid: 200, lineItems: [] }, prepared.snapshot.versions[`appointment:${appointmentId}`]);
    const result = await replay(secretary, prepared, cash);
    assert.equal(result.status, "applied", JSON.stringify(result));
    assert.deepEqual(await replay(secretary, prepared, cash), result);
    const bill = await prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId } });
    assert.equal(bill.status, "VERIFIED"); assert.equal(Number(bill.amountPaid), 200);
    assert.equal(await prisma.paymentRecord.count({ where: { appointmentId } }), 1);
  });
  await check("offline confirmed no-shows are idempotent, legacy skips are not strikes, and recall excuses the strike", async () => {
    await prisma.patientAttendancePolicy.update({ where: { id: 1 }, data: { activatedAt: new Date("2026-11-01T00:00:00Z") } });
    const session = await prisma.queueSession.findUniqueOrThrow({ where: { id: (await prisma.queue.findUniqueOrThrow({ where: { id: queueId } })).queueSessionId } });
    const visit = await prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctors[0].doctor.id, appointmentDate: session.queueDate,
      startTime: "12:00", endTime: "23:59", status: "IN_QUEUE", bookingPath: "SCHEDULE", source: "ONLINE", bookedById: patient.id,
      queue: { create: { patientId: patient.patient.id, queueSessionId: session.id,
        queueNumber: session.lastIssuedNumber + 1, status: "WAITING", createdById: patient.id } },
    }, include: { queue: true } });
    const prepared = await prepare(secretary);
    const path = `/doctor/queues/${visit.queue.id}/status`;
    const queueVersionKey = `queue:${visit.queue.id}`;
    const getStrike = () => prisma.patientNoShowStrike.findUnique({ where: { appointmentId: visit.id } });
    const forged = action(path, "PATCH", { status: "SKIPPED", confirmAbsence: true }, prepared.snapshot.versions[queueVersionKey]);
    assert.equal((await replay(secretary, prepared, forged)).status, "conflict");
    assert.equal(await getStrike(), null);

    const ordinarySkip = action(path, "PATCH", { status: "SKIPPED" }, prepared.snapshot.versions[queueVersionKey]);
    const skipped = await replay(secretary, prepared, ordinarySkip);
    assert.equal(skipped.status, "applied", JSON.stringify(skipped));
    assert.equal(await getStrike(), null);

    const call = action(path, "PATCH", { status: "CALLED" }, skipped.versions[queueVersionKey], { dependsOn: [ordinarySkip.id] });
    const recalled = await replay(secretary, prepared, call);
    assert.equal(recalled.status, "applied", JSON.stringify(recalled));
    mock.timers.tick(60000);
    const confirmation = action(path, "PATCH", { status: "SKIPPED", confirmAbsence: true }, recalled.versions[queueVersionKey], { dependsOn: [call.id] });
    mock.timers.tick(60000);
    const confirmed = await replay(secretary, prepared, confirmation);
    assert.equal(confirmed.status, "applied", JSON.stringify(confirmed));
    assert.deepEqual(await replay(secretary, prepared, confirmation), confirmed);
    const strike = await getStrike();
    assert.equal(strike.reason, "QUEUE_ABSENCE_CONFIRMED");
    assert.equal(strike.occurredAt.toISOString(), confirmation.createdAt);
    assert.equal(strike.excusedAt, null);

    const recall = action(path, "PATCH", { status: "CALLED" }, confirmed.versions[queueVersionKey], { dependsOn: [confirmation.id] });
    const corrected = await replay(secretary, prepared, recall);
    assert.equal(corrected.status, "applied", JSON.stringify(corrected));
    assert.equal((await getStrike()).excuseReason, "QUEUE_RECALLED");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: visit.id } })).status, "IN_QUEUE");

    const cancel = action(path, "PATCH", { status: "CANCELLED", reason: "Fixture clinic visit cancelled." }, corrected.versions[queueVersionKey], { dependsOn: [recall.id] });
    assert.equal((await replay(secretary, prepared, cancel)).status, "applied");
  });
  await check("certificate draft, signature and finish replay preserve one signed version and bill", async () => {
    assert.equal(env.STORAGE_DRIVER, "local", "Certificate test documents must stay local.");
    await prisma.doctorServicePriceRule.create({ data: { doctorId: doctors[0].doctor.id, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST", name: "Medical certificate", amount: 200, createdById: doctors[0].id, updatedById: doctors[0].id } });
    const prepared = await prepare(doctors[0]);
    const image = await sharp({ create: { width: 120, height: 40, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.8 } } }).png().toBuffer();
    const signature = action("/doctor/profile/signature", "PUT", { dataUrl: `data:image/png;base64,${image.toString("base64")}` }, prepared.snapshot.versions[`signature:${doctors[0].doctor.id}`]);
    assert.equal((await replay(doctors[0], prepared, signature)).status, "applied");
    const localCertificate = randomUUID();
    const create = action("/doctor/certificates", "POST", { patientId: registered.mapping[localPatient], appointmentId, purpose: "Work requirement", deliveryMethod: "HOSPITAL_PICKUP", idempotencyKey: randomUUID() }, undefined, { localId: localCertificate, localIds: { certificateId: localCertificate } });
    const created = await replay(doctors[0], prepared, create);
    assert.equal(created.status, "applied", JSON.stringify(created));
    const certificateId = created.mapping[localCertificate]; assert.ok(certificateId); certificateIds.add(certificateId);
    assert.deepEqual(await replay(doctors[0], prepared, create), created);
    assert.equal(created.versions[`appointment:${appointmentId}`], undefined, "An unrelated receipt must not authorize a changed visit.");
    const stale = action(`/doctor/appointments/${appointmentId}/diagnosis`, "PATCH", { diagnosis: "Should not replace the current diagnosis" }, latestDoctor.snapshot.versions[`appointment:${appointmentId}`], { dependsOn: [create.id] });
    assert.equal((await replay(doctors[0], prepared, stale)).status, "conflict");
    const draft = { template: "PATIENT_SCOPE_V1", statement: "The patient was examined at the outpatient department.", recommendations: "Follow the examining doctor's advice.", issueDate: "2026-11-03", validUntil: "", signature: [] };
    const save = action(`/doctor/certificates/${certificateId}`, "PUT", { draft, revision: 0 }, created.versions[`certificate:${certificateId}`], { dependsOn: [create.id] });
    const saved = await replay(doctors[0], prepared, save);
    assert.equal(saved.status, "applied", JSON.stringify(saved));
    const finish = action(`/doctor/certificates/${certificateId}/finalize`, "POST", { draft, revision: 1, confirmed: true }, saved.versions[`certificate:${certificateId}`], { dependsOn: [create.id, save.id, signature.id] });
    const finished = await replay(doctors[0], prepared, finish);
    assert.equal(finished.status, "applied", JSON.stringify(finished));
    assert.deepEqual(await replay(doctors[0], prepared, finish), finished);
    const certificate = await prisma.medicalCertificate.findUniqueOrThrow({ where: { id: certificateId }, include: { versions: true, request: { include: { paymentRecord: true } } } });
    assert.equal(certificate.status, "READY_FOR_RELEASE"); assert.equal(certificate.versions.length, 1);
    assert.ok(certificate.documentStoragePath); assert.equal(Number(certificate.request.paymentRecord.amountDue), 200);
    const deleteDraft = action(`/doctor/certificates/${certificateId}`, "DELETE", { revision: 2 }, finished.versions[`certificate:${certificateId}`], { dependsOn: [finish.id] });
    assert.equal((await replay(doctors[0], prepared, deleteDraft)).status, "conflict", "A prepared certificate cannot be deleted as a draft.");
  });
  await check("staff cannot mutate appointments, email invitations, or online payments through replay", async () => {
    for (const command of [action(`/doctor/appointments/${appointmentId}/cancel`, "PATCH", { reason: "No" }),
      action("/staff/walk-ins", "POST", { ...registration.data, invitePatient: true, inviteEmail: "private@example.test" })]) {
      const response = await api(staff, "/actions", { grantToken: staffPrepared.grant.token, action: command });
      assert.ok([200, 403].includes(response.status));
      if (response.status === 200) assert.equal(response.body.status, "conflict");
    }
    const online = await replay(secretary, currentSecretary, action(`/doctor/appointments/${appointmentId}/payment`, "POST", { method: "ONLINE", subtotal: 200, amountPaid: 200 }));
    assert.equal(online.status, "conflict");
  });
  await check("captured work outside the signed grant, revoked grants, and changed assignments are rejected", async () => {
    const outside = { ...registration, id: randomUUID(), createdAt: new Date(new Date(staffPrepared.grant.expiresAt).getTime() + 1).toISOString() };
    assert.equal((await api(staff, "/actions", { grantToken: staffPrepared.grant.token, action: outside })).status, 409);
    const payload = jwt.decode(staffPrepared.grant.token);
    await prisma.pwaOfflineDevice.update({ where: { id: payload.grantId }, data: { revokedAt: new Date() } });
    assert.equal((await api(staff, "/actions", { grantToken: staffPrepared.grant.token, action: registration })).status, 403);
    await prisma.doctorSecretary.update({ where: { userId: secretary.id }, data: { assignedDoctorId: doctors[1].doctor.id } });
    assert.equal((await api(secretary, "/actions", { grantToken: currentSecretary.grant.token, action: registration })).status, 403);
  });
  await check("retired LAN and offline paths remain sealed", async () => {
    for (const path of ["offline", "lan", "lan-sync", "clinic-outage"]) assert.equal((await fetch(`${origin}/api/${path}/prepare`, { method: "POST" })).status, 410);
  });
  console.log(`${checks} PWA offline replay checks passed.`);
} finally {
  mock.timers.reset();
  if (server) await new Promise(resolve => server.close(resolve));
  for (const reportPath of reportPaths) await rm(reportPath, { force: true });
  const documents = certificateIds.size ? await prisma.medicalCertificate.findMany({ where: { id: { in: [...certificateIds] } }, select: { documentStoragePath: true } }).catch(() => []) : [];
  for (const document of documents) if (document.documentStoragePath) await deleteMedicalRequestDocument(document.documentStoragePath);
  await prisma.$disconnect();
}

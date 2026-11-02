import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { bindAccountPairing } from "../../src/services/patientAccountPairingService.js";
import { completeAccountPairing } from "../../src/services/patientAccountConnectionService.js";
import { identityClient } from "../../src/security/supabaseIdentity.js";
import { patientAccountUserId } from "../../src/services/patientRecordAccessService.js";

// This file runs only in the disposable database created by the test runner.
const tag = randomUUID();
const password = "PendingRecord123!";
let server;
const today = getBusinessDateText();
function day(offset) {
  const value = new Date(`${today}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value;
}
async function account(label, roleCode, extra = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: {
    email: `${label}.${tag}@example.invalid`, passwordHash: await hash(password, 4), roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0", accountOrigin: "SELF_SIGNUP", ...extra,
  } });
}
async function api(path, token, body, method = body ? "POST" : "GET") {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
async function login(user) {
  const result = await api("/auth/login", "", { email: user.email, password });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.accessToken;
}
function ok(result, status = 200) { assert.equal(result.status, status, JSON.stringify(result.body)); return result.body; }

try {
  const [recordAccessTable] = await prisma.$queryRaw`
    SELECT relrowsecurity AS "rlsEnabled"
    FROM pg_class
    WHERE oid = '"PatientRecordAccess"'::regclass
  `;
  assert.equal(recordAccessTable.rlsEnabled, true, "Browser roles must not manage verified record ownership");
  const browserGrants = await prisma.$queryRaw`
    SELECT grantee, privilege_type
    FROM information_schema.table_privileges
    WHERE table_schema = 'public' AND table_name = 'PatientRecordAccess'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
  `;
  assert.deepEqual(browserGrants, [], "Verified record ownership must remain server-only");
  await ensureSystemRoles();
  const externalId = randomUUID();
  const online = await account("online", "PATIENT", { firebaseUid: `supabase:${externalId}`, emailVerifiedAt: new Date() });
  const outsider = await account("outsider", "PATIENT");
  const staff = await account("staff", "OPD_STAFF", { opdStaff: { create: {
    firstName: "Counter", lastName: "Reviewer", contactNumber: "09178889999", employeeNumber: randomUUID(), position: "OPD Staff",
  } } });
  const doctorUser = await account("doctor", "DOCTOR", { doctor: { create: {
    firstName: "Clinic", lastName: "Doctor", contactNumber: "09179998888", licenseNumber: randomUUID(), specialization: "INTERNAL MEDICINE", roomNumber: "101",
  } } });
  const doctor = await prisma.doctor.findUniqueOrThrow({ where: { userId: doctorUser.id } });
  const shell = await account("counter", "PATIENT", { accountOrigin: "STAFF_REGISTERED", passwordHash: null });
  const identity = { firstName: "Patient", middleName: "Middle", lastName: "Fixture", dateOfBirth: "1990-01-01", contactNumber: "09171234567", addressLine: "Fictional address", isExistingHospitalPatient: true };
  const previous = await prisma.patient.create({ data: { ...identity, dateOfBirth: new Date(identity.dateOfBirth), contactNumberNormalized: "9171234567", userId: shell.id } });
  const oldVisit = await prisma.appointment.create({ data: {
    doctorId: doctor.id, patientId: previous.id, appointmentDate: day(-3), startTime: "09:00", endTime: "09:30", bookingPath: "SCHEDULE", source: "WALK_IN", bookedById: staff.id, status: "COMPLETED", reasonForVisit: "Private previous concern", diagnosis: "Private previous diagnosis", completedAt: day(-3),
  } });
  const oldRequest = await prisma.medicalRequest.create({ data: {
    patientId: previous.id, appointmentId: oldVisit.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Previous private purpose", deliveryMethod: "ONLINE", status: "RELEASED",
  } });
  const oldPayment = await prisma.paymentRecord.create({ data: {
    medicalRequestId: oldRequest.id, subtotal: 200, amountDue: 200, amountPaid: 0, method: "CASH", status: "UNPAID", isPosted: true,
  } });
  await prisma.doctorSchedule.createMany({ data: [
    { date: day(0), mode: "SCHEDULE" }, { date: day(1), mode: "APPOINTMENT" },
  ].map(({ date, mode }) => ({
    doctorId: doctor.id, dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date.getUTCDay()],
    bookingMethod: mode, startTime: "00:00", endTime: "23:59", patientBookingOpensAt: "00:00", slotDurationMinutes: 30, maxPatients: 100,
    effectiveFrom: day(-7), createdById: doctorUser.id,
  })) });
  await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.id, category: "MEDICAL_REQUEST", code: "REQUEST_MEDICAL_CERTIFICATE", name: "Medical certificate", amount: 200, createdById: doctorUser.id, updatedById: doctorUser.id } });
  server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  const patientToken = await login(online), staffToken = await login(staff);
  const created = ok(await api("/patient/profile", patientToken, { ...identity, needsCompletion: true }, "PUT"));
  const currentId = created.profile.id;
  assert.notEqual(currentId, previous.id);
  const sent = ok(await api("/patient/record-claims/from-profile", patientToken, {}), 201);
  assert.equal(sent.claim.targetPatientId, previous.id);
  const auth = ok(await api("/auth/me", patientToken));
  assert.equal(auth.user.profileComplete, true);
  assert.equal(auth.user.pendingRecordClaim, true);
  assert.equal(auth.redirectPath, "/patient/dashboard");
  const inbox = ok(await api(`/staff/record-links?search=${encodeURIComponent(online.email)}`, staffToken));
  assert.equal(inbox.items[0].id, sent.claim.id);
  assert.ok(ok(await api("/notifications", staffToken)).notifications.some(n => n.title === "Patient record link request"));
  assert.deepEqual(ok(await api("/patient/appointments", patientToken)).appointments, []);
  assert.deepEqual(ok(await api("/patient/payments", patientToken)).payments, []);
  assert.deepEqual(ok(await api("/patient/medical-requests", patientToken)).requests, []);
  assert.equal((await api(`/patient/payments/${oldPayment.id}/pay`, patientToken, { method: "CASH", amountPaid: 0 }, "PATCH")).status, 404);
  assert.equal((await api(`/patient/medical-requests/${oldRequest.id}/document`, patientToken)).status, 404);

  const reserved = ok(await api("/patient/appointments", patientToken, { doctorId: doctor.id, appointmentDate: day(1).toISOString().slice(0, 10), startTime: "10:00", bookingPath: "APPOINTMENT", reasonForVisit: "New appointment concern" }), 201);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: reserved.appointment.id } })).patientId, currentId);
  ok(await api(`/patient/appointments/${reserved.appointment.id}/cancel`, patientToken, { reason: "Different day preferred" }, "PATCH"));
  const queued = ok(await api("/patient/appointments", patientToken, { doctorId: doctor.id, appointmentDate: today, bookingPath: "SCHEDULE", reasonForVisit: "New clinic concern" }), 201);
  assert.ok(queued.appointment.queue.queueNumber > 0);
  assert.equal(ok(await api("/patient/queue", patientToken)).queues.length, 1);

  const completed = await prisma.appointment.create({ data: { patientId: currentId, doctorId: doctor.id, appointmentDate: day(-1), startTime: "11:00", endTime: "11:30", bookingPath: "APPOINTMENT", source: "ONLINE", bookedById: online.id, status: "COMPLETED", completedAt: day(-1), diagnosis: "Current diagnosis" } });
  const visits = ok(await api("/patient/medical-request-visits", patientToken)).visits;
  assert.deepEqual(visits.map(v => v.id), [completed.id]);
  const newRequest = ok(await api("/patient/medical-requests", patientToken, { appointmentId: completed.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Current school purpose", deliveryMethod: "ONLINE" }), 201);
  assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: newRequest.request.id } })).patientId, currentId);
  await prisma.paymentRecord.update({ where: { medicalRequestId: newRequest.request.id }, data: { isPosted: true } });
  const currentBills = ok(await api("/patient/payments", patientToken)).payments;
  assert.equal(currentBills.length, 1);
  ok(await api(`/patient/payments/${currentBills[0].id}/pay`, patientToken, { method: "CASH", amountPaid: 0 }, "PATCH"));

  const recordCount = await prisma.patient.count();
  const beforeOld = await prisma.patient.findUniqueOrThrow({ where: { id: previous.id } });
  const beforeCurrent = await prisma.patient.findUniqueOrThrow({ where: { id: currentId } });
  const activity = await prisma.appointment.findMany({ orderBy: { id: "asc" } });
  const originalSession = identityClient.sessions.getSession, originalIdentity = identityClient.users.getUser;
  const originalSecret = env.PATIENT_ACCOUNT_PAIRING_SECRET;
  try {
    env.PATIENT_ACCOUNT_PAIRING_SECRET = "5".repeat(64);
    identityClient.sessions.getSession = async id => ({ id, userId: externalId, status: "active", expireAt: Math.floor(Date.now() / 1000) + 3600 });
    const provider = async () => ({ id: externalId, email: online.email, email_confirmed_at: new Date().toISOString(), legalAcceptedAt: new Date().toISOString() });
    identityClient.users.getUser = provider;
    const issued = ok(await api(`/staff/patients/${previous.id}/account-pairings`, staffToken, { physicalIdChecked: true, legacyClaimId: sent.claim.id }), 201);
    const bound = await bindAccountPairing({ actorUserId: online.id, clerkUserId: externalId, clerkSessionId: randomUUID() }, { code: issued.code }, { secretHex: env.PATIENT_ACCOUNT_PAIRING_SECRET, fetchClerkUser: provider });
    assert.equal(bound.pairing.status, "BOUND");
    assert.equal(await prisma.patientRecordAccess.count(), 0, "a bound code alone must not expose the previous record");
    assert.equal(ok(await api("/patient/appointments", patientToken)).appointments.some(a => a.id === oldVisit.id), false);
    assert.equal((await api(`/staff/account-pairings/${issued.pairing.id}/complete`, staffToken, { physicalIdChecked: false, expectedLegacyClaimId: sent.claim.id, note: "Not checked" })).status, 400);
    await assert.rejects(completeAccountPairing({ actorUserId: staff.id }, issued.pairing.id,
      { physicalIdChecked: true, expectedLegacyClaimId: sent.claim.id },
      { audit: async () => { throw new Error("Injected verification failure"); } }), /Injected verification failure/);
    assert.equal(await prisma.patientRecordAccess.count(), 0, "failed verification must roll back the access grant");
    assert.equal((await prisma.patientAccountPairing.findUniqueOrThrow({ where: { id: issued.pairing.id } })).consumedAt, null);
    assert.equal((await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: sent.claim.id } })).status, "PENDING");
    ok(await api(`/staff/account-pairings/${issued.pairing.id}/complete`, staffToken, { physicalIdChecked: true, expectedLegacyClaimId: sent.claim.id, note: "Physical ID and signed-in account checked." }));
  } finally {
    env.PATIENT_ACCOUNT_PAIRING_SECRET = originalSecret;
    identityClient.sessions.getSession = originalSession; identityClient.users.getUser = originalIdentity;
  }
  assert.equal(await prisma.patient.count(), recordCount);
  assert.deepEqual(await prisma.patient.findUniqueOrThrow({ where: { id: previous.id } }), beforeOld);
  assert.deepEqual(await prisma.patient.findUniqueOrThrow({ where: { id: currentId } }), beforeCurrent);
  assert.deepEqual(await prisma.appointment.findMany({ orderBy: { id: "asc" } }), activity);
  assert.equal(await patientAccountUserId(previous), online.id);
  assert.ok(ok(await api("/patient/appointments", patientToken)).appointments.some(a => a.id === oldVisit.id));
  assert.ok(ok(await api("/patient/payments", patientToken)).payments.some(p => p.id === oldPayment.id));
  assert.ok(ok(await api("/patient/medical-requests", patientToken)).requests.some(r => r.id === oldRequest.id));
  assert.ok(ok(await api("/patient/medical-request-visits", patientToken)).visits.some(v => v.id === oldVisit.id));
  const laterRequest = ok(await api("/patient/medical-requests", patientToken, { appointmentId: oldVisit.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Verified previous visit", deliveryMethod: "ONLINE" }), 201);
  assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: laterRequest.request.id } })).patientId, previous.id);
  ok(await api(`/patient/payments/${oldPayment.id}/pay`, patientToken, { method: "CASH", amountPaid: 0 }, "PATCH"));
  const otherToken = await login(outsider);
  ok(await api("/patient/profile", otherToken, { ...identity, firstName: "Other", needsCompletion: true }, "PUT"));
  assert.equal(ok(await api("/patient/appointments", otherToken)).appointments.some(a => a.id === oldVisit.id), false);
  assert.equal((await api(`/patient/payments/${oldPayment.id}/pay`, otherToken, { method: "CASH", amountPaid: 0 }, "PATCH")).status, 404);
  const after = ok(await api("/auth/me", patientToken));
  assert.equal(after.user.pendingRecordClaim, false);
  assert.equal(after.user.profileComplete, true);
  const savedAccount = await account("savedsignup", "PATIENT", { pendingPatientProfile: identity });
  const savedToken = await login(savedAccount);
  assert.equal(ok(await api("/auth/me", savedToken)).user.profileComplete, true);
  assert.equal(await prisma.patient.count({ where: { userId: savedAccount.id } }), 1);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: savedAccount.id } })).pendingPatientProfile, null);
  assert.equal(ok(await api("/patient/appointments", savedToken)).appointments.length, 0);
  console.log("Pending account: dashboard, booking, cancellation, same-day queue, new requests/payments passed. Previous history remains private until ID-checked completion; both records and all activity preserved.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
}

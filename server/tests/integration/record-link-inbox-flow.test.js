import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { identityClient } from "../../src/security/supabaseIdentity.js";
import { bindAccountPairing } from "../../src/services/patientAccountPairingService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { checkStaffNotifications } from "../../src/services/staffNotificationService.js";

const suffix = randomUUID();
const users = [], patients = [], auditIds = [], claimIds = [];
const password = "UnifiedInbox123!";
let server, removedPermission;
async function user(label, roleCode, { profile = false, online = false } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const result = await prisma.user.create({ data: {
    email: `${label.toLowerCase()}.${suffix}@example.invalid`, roleId: role.id,
    passwordHash: await hash(password, 4), termsAcceptedAt: new Date(), termsVersion: "1.0",
    accountOrigin: roleCode === "PATIENT" && !online ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    firebaseUid: online ? `supabase:${randomUUID()}` : null,
    emailVerifiedAt: online ? new Date() : null,
    ...(profile ? { opdStaff: { create: { firstName: "Mira", lastName: label, contactNumber: `0917${String(users.length).padStart(7, "0")}`, employeeNumber: randomUUID(), position: "OPD" } } } : {}),
  } });
  users.push(result.id);
  return result;
}
async function patient(account, firstName) {
  const result = await prisma.patient.create({ data: {
    userId: account.id, firstName, middleName: "Middle", lastName: "Fixture", dateOfBirth: new Date("1990-01-01"),
    contactNumber: "09171234567", addressLine: "Fictional address",
  } });
  patients.push(result.id);
  return result;
}
async function flag(actor, target, other = null, createdAt = new Date(), source = "PATIENT_DISMISSAL") {
  const result = await prisma.auditTrail.create({ data: {
    actorUserId: actor.id, action: "DUPLICATE_PATIENT_RECORD_SUSPECTED", entityType: "PATIENT",
    entityId: target, createdAt, newValues: { otherPatientId: other, source },
  } });
  auditIds.push(result.id);
  return result;
}
async function request(path, token, body, method = body ? "POST" : "GET") {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
}
async function token(account) {
  const result = await request("/auth/login", null, { email: account.email, password });
  assert.equal(result.status, 200);
  return result.body.accessToken;
}
async function completeRequestWithCounterCode(staffToken, requester, targetPatientId, claimId) {
  // The real controllers issue and complete the code. Only external identity
  // verification is replaced, so the fixture never reaches live Supabase data.
  const profilesBeforeBinding = await prisma.patient.count({ where: { userId: requester.id } });
  const originalSecret = env.PATIENT_ACCOUNT_PAIRING_SECRET;
  const originalSession = identityClient.sessions.getSession;
  const originalIdentityUser = identityClient.users.getUser;
  const fixtureSecret = "4".repeat(64);
  const externalUserId = requester.firebaseUid.slice("supabase:".length);
  const externalSessionId = randomUUID();
  const providerUser = async () => ({
    id: externalUserId, email: requester.email, email_confirmed_at: new Date().toISOString(),
    legalAcceptedAt: new Date().toISOString(),
  });
  try {
    env.PATIENT_ACCOUNT_PAIRING_SECRET = fixtureSecret;
    identityClient.sessions.getSession = async (id) => ({
      id, userId: externalUserId, status: "active", expireAt: Math.floor(Date.now() / 1000) + 3600,
    });
    identityClient.users.getUser = providerUser;
    const issued = await request(`/staff/patients/${targetPatientId}/account-pairings`, staffToken, {
      physicalIdChecked: true, legacyClaimId: claimId,
    });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    assert.match(issued.body.code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    const bound = await bindAccountPairing({
      actorUserId: requester.id, clerkUserId: externalUserId, clerkSessionId: externalSessionId,
    }, { code: issued.body.code }, { secretHex: fixtureSecret, fetchClerkUser: providerUser });
    assert.equal(bound.pairing.status, "BOUND");
    assert.equal(await prisma.patient.count({ where: { userId: requester.id } }), profilesBeforeBinding, "code binding cannot change the current profile");
    const connected = await request(`/staff/account-pairings/${issued.body.pairing.id}/complete`, staffToken, {
      physicalIdChecked: true, expectedLegacyClaimId: claimId, note: "Physical ID verified at the counter.",
    });
    assert.equal(connected.status, 200, JSON.stringify(connected.body));
    assert.deepEqual(connected.body.connection, { patientId: targetPatientId, status: "CONSUMED" });
  } finally {
    env.PATIENT_ACCOUNT_PAIRING_SECRET = originalSecret;
    identityClient.sessions.getSession = originalSession;
    identityClient.users.getUser = originalIdentityUser;
  }
}
const review = { decision: "DIFFERENT_PATIENTS", physicalIdChecked: true, note: "Physical IDs confirm separate family members sharing a phone." };

try {
  await ensureSystemRoles();
  const staff = await user("Reviewer", "OPD_STAFF", { profile: true });
  const secondStaff = await user("SecondReviewer", "OPD_STAFF", { profile: true });
  const shell = await user("Counter", "PATIENT");
  const online = await user("Account", "PATIENT", { online: true });
  const otherOnline = await user("OtherAccount", "PATIENT", { online: true });
  const counter = await patient(shell, "Counter");
  const other = await patient(otherOnline, "Other");
  const claim = await prisma.patientRecordClaim.create({ data: {
    claimantUserId: online.id, targetPatientId: counter.id, submittedFullName: "Account Fixture",
    submittedContactNumber: "09171234567", submittedDateOfBirth: new Date("1990-01-01"),
    submittedAt: new Date("2026-10-02T00:00:00Z"),
  } });
  claimIds.push(claim.id);
  const historicalClaim = await prisma.patientRecordClaim.create({ data: {
    claimantUserId: otherOnline.id, targetPatientId: other.id, status: "APPROVED",
    submittedAt: new Date("2026-10-02T12:00:00Z"), reviewedAt: new Date("2026-10-03T12:00:00Z"),
    reviewedById: staff.id, resolvedAt: new Date("2026-10-03T12:00:00Z"),
  } });
  claimIds.push(historicalClaim.id);
  const firstFlag = await flag(staff, counter.id, other.id, new Date("2026-10-03T00:00:00Z"), "WALK_IN");
  const absentFlag = await flag(staff, randomUUID(), null, claim.submittedAt);
  const oldFlags = Array.from({ length: 105 }, (_, index) => ({
    id: randomUUID(), actorUserId: staff.id, action: "DUPLICATE_PATIENT_RECORD_SUSPECTED", entityType: "PATIENT",
    entityId: counter.id, newValues: { otherPatientId: null, source: "PATIENT_DISMISSAL" },
    createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, index)),
  }));
  await prisma.auditTrail.createMany({ data: oldFlags }); auditIds.push(...oldFlags.map(row => row.id));
  const beforePatients = await prisma.patient.findMany({ where: { id: { in: patients } }, orderBy: { id: "asc" } });
  const beforeClaim = await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: claim.id } });
  const originalFlag = await prisma.auditTrail.findUniqueOrThrow({ where: { id: firstFlag.id } });

  server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  const staffToken = await token(staff), secondToken = await token(secondStaff), patientToken = await token(online);
  assert.equal((await request("/staff/record-links")).status, 401);
  assert.equal((await request("/staff/record-links", patientToken)).status, 403);
  assert.equal((await request(`/staff/duplicate-flags/${firstFlag.id}/review`, patientToken, review)).status, 403);
  assert.equal((await request("/staff/record-links?pageSize=51", staffToken)).status, 400);
  assert.equal((await request(`/staff/duplicate-flags/invalid/review`, staffToken, review)).status, 400);
  assert.equal((await request(`/staff/duplicate-flags/${randomUUID()}/review`, staffToken, review)).status, 404);
  assert.equal((await request(`/staff/duplicate-flags/${firstFlag.id}/review`, staffToken, { ...review, physicalIdChecked: false })).status, 400);
  assert.equal((await request(`/staff/duplicate-flags/${firstFlag.id}/review`, staffToken, { ...review, note: " " })).status, 400);

  const all = [];
  let cursor;
  do {
    const result = await request(`/staff/record-links?pageSize=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, staffToken);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    all.push(...result.body.items); cursor = result.body.nextCursor;
    assert.equal(result.body.hasMore, Boolean(cursor));
  } while (cursor);
  assert.equal(all.length, 108, "all old flags must remain reachable past the former 90-day/100-row limits");
  assert.equal(new Set(all.map(item => `${item.type}:${item.id}`)).size, all.length);
  assert.equal(all[0].id, firstFlag.id);
  assert.deepEqual(new Set(all.slice(1, 3).map(item => item.type)), new Set(["ACCOUNT_CONNECTION", "POSSIBLE_DUPLICATE"]));
  assert.ok(all.every((item, index) => index === 0 || item.requestedAt <= all[index - 1].requestedAt));
  const absent = all.find(item => item.id === absentFlag.id);
  assert.equal(absent.duplicate.existingPatient, null); assert.equal(absent.duplicate.otherPatient, null);
  const pair = all.find(item => item.id === firstFlag.id);
  assert.equal(pair.duplicate.existingPatient.accountEmail, null);
  assert.equal(pair.duplicate.otherPatient.accountEmail, otherOnline.email);
  assert.equal(pair.duplicate.otherPatient.hasOnlineAccount, true);
  const emailSearch = await request(`/staff/record-links?search=${encodeURIComponent(otherOnline.email)}`, staffToken);
  assert.deepEqual(emailSearch.body.items.map(item => item.id), [firstFlag.id]);
  const claimSearch = await request(`/staff/record-links?search=${encodeURIComponent(online.email)}`, staffToken);
  assert.equal(claimSearch.body.items.find(item => item.type === "ACCOUNT_CONNECTION").claim.id, claim.id);
  const tokenSearch = await request("/staff/record-links?search=Other%20Fixture", staffToken);
  assert.deepEqual(tokenSearch.body.items.map(item => item.id), [firstFlag.id], "first and last name can match across a middle name");
  const literalSearch = await request("/staff/record-links?search=%25", staffToken);
  assert.deepEqual(literalSearch.body.items, [], "search wildcard characters must be literal");
  const firstSinglePage = await request("/staff/record-links?pageSize=1", staffToken);
  const secondSinglePage = await request(`/staff/record-links?pageSize=1&cursor=${encodeURIComponent(firstSinglePage.body.nextCursor)}`, staffToken);
  const thirdSinglePage = await request(`/staff/record-links?pageSize=1&cursor=${encodeURIComponent(secondSinglePage.body.nextCursor)}`, staffToken);
  assert.deepEqual([firstSinglePage, secondSinglePage, thirdSinglePage].map(page => page.body.items[0].id), all.slice(0, 3).map(item => item.id),
    "cursor continuation must preserve equal-timestamp ordering across both types");

  const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "PATIENT_RECORD_CLAIM_REVIEW" } });
  removedPermission = await prisma.rolePermission.delete({ where: { roleId_permissionId: { roleId: staff.roleId, permissionId: permission.id } } });
  assert.equal((await request("/staff/record-links", staffToken)).status, 403);
  assert.equal((await request(`/staff/duplicate-flags/${firstFlag.id}/review`, staffToken, review)).status, 403);
  await prisma.rolePermission.create({ data: removedPermission }); removedPermission = null;

  const outcomes = await Promise.all([
    request(`/staff/duplicate-flags/${firstFlag.id}/review`, staffToken, review),
    request(`/staff/duplicate-flags/${firstFlag.id}/review`, secondToken, { ...review, decision: "DUPLICATE_NEEDS_CORRECTION" }),
  ]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409], JSON.stringify(outcomes));
  const decided = outcomes.find(result => result.status === 200).body.item;
  assert.ok(["DIFFERENT_PATIENTS", "DUPLICATE_NEEDS_CORRECTION"].includes(decided.status));
  assert.ok(decided.reviewedAt); assert.ok(decided.reviewedBy.name.startsWith("Mira "));
  assert.equal(decided.reviewNote, review.note);
  assert.equal((await request(`/staff/duplicate-flags/${firstFlag.id}/review`, staffToken, review)).status, 409);
  assert.equal((await request(`/staff/duplicate-flags/${absentFlag.id}/review`, staffToken, review)).status, 200,
    "missing record references do not require inventing a second patient");
  const history = await request("/staff/record-links?status=HISTORY", staffToken);
  assert.equal(history.status, 200); assert.equal(history.body.items.length, 3);
  assert.equal(history.body.items.find(item => item.id === historicalClaim.id).type, "ACCOUNT_CONNECTION");
  const savedDecision = history.body.items.find(item => item.id === firstFlag.id);
  assert.equal(savedDecision.status, decided.status); assert.deepEqual(savedDecision.reviewedBy, decided.reviewedBy);
  assert.equal(await prisma.auditTrail.count({ where: { action: "PATIENT_DUPLICATE_FLAG_REVIEWED", entityType: "PATIENT_DUPLICATE_FLAG", entityId: firstFlag.id } }), 1);
  assert.deepEqual(await prisma.auditTrail.findUniqueOrThrow({ where: { id: firstFlag.id } }), originalFlag);
  assert.deepEqual(await prisma.patient.findMany({ where: { id: { in: patients } }, orderBy: { id: "asc" } }), beforePatients);
  assert.deepEqual(await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: claim.id } }), beforeClaim);
  assert.equal(await prisma.patientAccountPairing.count(), 0);

  // A newly activated account can search for its old record without creating a
  // fresh Patient that would make a later connection unsafe.
  const requester = await user("RequestingAccount", "PATIENT", { online: true });
  const requesterToken = await token(requester);
  const lookupIdentity = {
    firstName: "Different", middleName: "", lastName: "Person",
    dateOfBirth: "1980-05-06", contactNumber: "09178881111",
  };
  const noMatchIdentity = { ...lookupIdentity, contactNumber: "09179998888" };
  const patientCount = await prisma.patient.count();
  const claimCount = await prisma.patientRecordClaim.count();
  const linkNoticeWhere = { deduplicationKey: { startsWith: "staff:record-link:" } };
  const linkNoticeCount = await prisma.notification.count({ where: linkNoticeWhere });
  assert.equal((await request("/patient/record-claims/matches", null, lookupIdentity)).status, 401);
  assert.equal((await request("/patient/record-claims/matches", staffToken, lookupIdentity)).status, 403);
  assert.equal((await request("/patient/record-claims/matches", requesterToken, { ...lookupIdentity, firstName: "Invalid2" })).status, 400);
  assert.equal((await request("/patient/record-claims/matches", requesterToken, { ...lookupIdentity, contactNumber: "0917" })).status, 400);
  const noMatch = await request("/patient/record-claims/matches", requesterToken, noMatchIdentity);
  assert.equal(noMatch.status, 200, JSON.stringify(noMatch.body));
  assert.deepEqual(noMatch.body.candidates, []);
  assert.equal(await prisma.patient.count(), patientCount, "a lookup with no match must not create a Patient");
  assert.equal(await prisma.patientRecordClaim.count(), claimCount, "a lookup with no match must not submit a claim");
  assert.equal(await prisma.notification.count({ where: linkNoticeWhere }), linkNoticeCount,
    "a lookup without a submitted request must not notify OPD staff");
  assert.equal((await request("/patient/record-claims/matches", patientToken, lookupIdentity)).status, 409,
    "an account with a pending request cannot probe for another record");
  const ownerToken = await token(otherOnline);
  assert.equal((await request("/patient/record-claims/matches", ownerToken, lookupIdentity)).status, 409,
    "an account owning a Patient cannot start a merge through lookup");

  const matchedPatients = [];
  for (const label of ["Alpha", "Beta", "Gamma", "Delta"]) {
    const account = await user(`Lookup${label}`, "PATIENT");
    const matched = await patient(account, label);
    await prisma.patient.update({ where: { id: matched.id }, data: {
      contactNumber: lookupIdentity.contactNumber, contactNumberNormalized: lookupIdentity.contactNumber.slice(-10),
    } });
    matchedPatients.push(matched);
  }
  const beforeMatchedLookup = await prisma.patient.findMany({ where: { id: { in: patients } }, orderBy: { id: "asc" } });
  const matches = await request("/patient/record-claims/matches", requesterToken, lookupIdentity);
  assert.equal(matches.status, 200, JSON.stringify(matches.body));
  assert.equal(matches.body.candidates.length, 3, "eligible candidate disclosure is capped at three");
  for (const candidate of matches.body.candidates) {
    assert.ok(matchedPatients.some(row => row.id === candidate.id));
    assert.deepEqual(Object.keys(candidate).sort(), ["id", "maskedName", "contactNumberSuffix", "birthYear", "lastVisitMonth", "registeredOn", "matchReason"].sort());
    assert.equal(candidate.matchReason, "PHONE");
    assert.equal(candidate.contactNumberSuffix, "1111");
    assert.equal(candidate.birthYear, 1990);
    assert.match(candidate.maskedName, /•/);
    assert.equal(JSON.stringify(candidate).includes("Fictional address"), false);
    assert.equal(JSON.stringify(candidate).includes(lookupIdentity.contactNumber), false);
  }
  assert.deepEqual(await prisma.patient.findMany({ where: { id: { in: patients } }, orderBy: { id: "asc" } }), beforeMatchedLookup);
  assert.equal(await prisma.patientRecordClaim.count(), claimCount, "candidate disclosure alone must not submit a claim");
  const surfaced = await prisma.auditTrail.findFirstOrThrow({ where: {
    actorUserId: requester.id, action: "PATIENT_RECORD_MATCH_SURFACED",
  }, orderBy: { createdAt: "desc" } });
  assert.deepEqual(surfaced.newValues, { resultCount: 3 });
  assert.equal(surfaced.entityId, null);

  const target = matches.body.candidates[0];
  const declined = matches.body.candidates[1];
  assert.equal((await request(`/patient/record-claims/${declined.id}`, requesterToken, undefined, "DELETE")).status, 200);
  const dismissal = await prisma.patientRecordClaim.findUniqueOrThrow({ where: {
    claimantUserId_targetPatientId: { claimantUserId: requester.id, targetPatientId: declined.id },
  } });
  claimIds.push(dismissal.id);
  const matchesAfterDismissal = await request("/patient/record-claims/matches", requesterToken, lookupIdentity);
  assert.equal(matchesAfterDismissal.status, 200);
  assert.equal(matchesAfterDismissal.body.candidates.some(candidate => candidate.id === declined.id), false);
  assert.equal(await prisma.notification.count({ where: linkNoticeWhere }), linkNoticeCount,
    "matched lookup and dismissal must not create a connection-request notification");
  const submitted = await request("/patient/record-claims", requesterToken, { ...lookupIdentity, targetPatientId: target.id });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  claimIds.push(submitted.body.claim.id);
  assert.equal(submitted.body.claim.status, "PENDING");
  assert.equal(await prisma.patient.count({ where: { userId: requester.id } }), 0);
  const submissionEvent = await prisma.auditTrail.findFirstOrThrow({ where: {
    actorUserId: requester.id, action: "PATIENT_RECORD_CLAIM_SUBMITTED", entityId: submitted.body.claim.id,
  } });
  const requestNoticeWhere = { deduplicationKey: { startsWith: `staff:record-link:${submissionEvent.id}:` } };
  const requestNotices = await prisma.notification.findMany({ where: requestNoticeWhere });
  assert.deepEqual(requestNotices.map(notice => notice.userId).sort(), [staff.id, secondStaff.id].sort(),
    "only active OPD reviewers receive the submitted-request notification");
  for (const notice of requestNotices) {
    assert.equal(notice.deduplicationKey, `staff:record-link:${submissionEvent.id}:${notice.userId}`);
    assert.equal(notice.title, "Patient record link request");
    assert.equal(notice.channel, "IN_APP");
    assert.equal(notice.status, "SENT");
    assert.equal(notice.readAt, null);
    assert.match(notice.message, /Patients > Record Links/);
    assert.equal(notice.message.includes(requester.email), false);
    assert.equal(notice.message.includes(lookupIdentity.contactNumber), false);
  }
  const staffInbox = await request("/notifications", staffToken);
  assert.equal(staffInbox.status, 200);
  const ownNotice = requestNotices.find(notice => notice.userId === staff.id);
  assert.equal(staffInbox.body.notifications.filter(notice => notice.id === ownNotice.id).length, 1);
  assert.ok(staffInbox.body.unreadCount >= 1);
  assert.equal((await request("/notifications", requesterToken)).body.notifications.some(notice => notice.title === "Patient record link request"), false);
  const pendingRequest = await request(`/staff/record-links?search=${encodeURIComponent(requester.email)}`, staffToken);
  assert.equal(pendingRequest.status, 200);
  assert.equal(pendingRequest.body.items.length, 1);
  assert.equal(pendingRequest.body.items[0].id, submitted.body.claim.id);
  assert.equal(pendingRequest.body.items[0].type, "ACCOUNT_CONNECTION");
  assert.equal(pendingRequest.body.items[0].status, "PENDING");
  assert.equal(pendingRequest.body.items[0].claim.record.patientId, target.id);
  await request("/notifications", staffToken);
  await request(`/staff/record-links?search=${encodeURIComponent(requester.email)}`, staffToken);
  assert.equal(await checkStaffNotifications(), 0, "backfill must not duplicate a transactionally sent request notification");
  assert.equal(await prisma.notification.count({ where: requestNoticeWhere }), 2,
    "refreshing inboxes and backfill retain one notification per OPD reviewer and submission");

  await completeRequestWithCounterCode(staffToken, requester, target.id, submitted.body.claim.id);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: target.id } })).userId, requester.id);
  const remainingPending = await request(`/staff/record-links?search=${encodeURIComponent(requester.email)}`, staffToken);
  assert.deepEqual(remainingPending.body.items, []);
  const connectedHistory = await request(`/staff/record-links?status=HISTORY&search=${encodeURIComponent(requester.email)}`, staffToken);
  const approvedRequest = connectedHistory.body.items.find(item => item.id === submitted.body.claim.id);
  assert.equal(approvedRequest.status, "APPROVED");
  assert.deepEqual(approvedRequest.reviewedBy, { userId: staff.id, name: "Mira Reviewer" });
  assert.equal(approvedRequest.reviewNote, "Physical ID verified at the counter.");
  assert.ok(approvedRequest.reviewedAt);
  assert.equal((await request("/patient/record-claims/matches", requesterToken, lookupIdentity)).status, 409);

  // Saved-profile ambiguity is limited to records with the same name and birth date.
  // Request submission receives only a candidate choice, never editable identity.
  const snapshotTargets = [];
  for (const label of ["First", "Second", "Third"]) {
    const account = await user(`SavedIdentity${label}`, "PATIENT");
    const exact = await patient(account, lookupIdentity.firstName);
    await prisma.patient.update({ where: { id: exact.id }, data: {
      lastName: lookupIdentity.lastName, dateOfBirth: new Date(lookupIdentity.dateOfBirth),
      contactNumber: lookupIdentity.contactNumber, contactNumberNormalized: lookupIdentity.contactNumber.slice(-10),
    } });
    snapshotTargets.push(exact);
  }
  const snapshotRequester = await user("SavedSignupAccount", "PATIENT", { online: true });
  const snapshotToken = await token(snapshotRequester);
  assert.equal((await request("/patient/record-claims/from-profile", snapshotToken, {})).status, 409,
    "an account without saved signup details must not manufacture a claim");
  assert.equal((await request("/patient/record-claims/from-profile", snapshotToken, lookupIdentity)).status, 400,
    "request identity cannot be supplied or changed in the submission body");
  const signupDetails = {
    needsCompletion: true, firstName: " Different ", middleName: " Online ", lastName: " Person ", suffix: " Jr. ",
    dateOfBirth: "1980-05-06", contactNumber: " 09178881111 ", gender: " Male ",
    addressLine: " Saved address in Balayan ", city: " Balayan ", province: " Batangas ", postalCode: " 4213 ",
    isExistingHospitalPatient: true, hospitalPatientNumber: " Previous-001 ",
    lastHospitalVisitDate: "2025-04-02", previousHospitalDoctor: " Prior Doctor ",
    email: "untrusted@example.invalid", userId: randomUUID(),
  };
  assert.equal((await request("/patient/profile", snapshotToken, { ...signupDetails, firstName: "Invalid2" }, "PUT")).status, 400);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: snapshotRequester.id } })).pendingPatientProfile, null);
  const signupMatch = await request("/patient/profile", snapshotToken, signupDetails, "PUT");
  assert.equal(signupMatch.status, 200, JSON.stringify(signupMatch.body));
  patients.push(signupMatch.body.profile.id);
  assert.equal(await prisma.patient.count({ where: { userId: snapshotRequester.id } }), 1);
  const savedSnapshot = await prisma.patient.findUniqueOrThrow({ where: { userId: snapshotRequester.id } });
  assert.ok(savedSnapshot);
  assert.equal(savedSnapshot.firstName, "Different");
  assert.equal(savedSnapshot.middleName, "Online");
  assert.equal(savedSnapshot.lastName, "Person");
  assert.equal(savedSnapshot.contactNumber, lookupIdentity.contactNumber);
  assert.equal(savedSnapshot.addressLine, "Saved address in Balayan");
  assert.equal(Object.hasOwn(savedSnapshot, "email"), false);
  assert.equal(savedSnapshot.userId, snapshotRequester.id);
  const reloaded = await request("/patient/profile", snapshotToken);
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.body.profile.id, savedSnapshot.id);
  assert.equal(Boolean(reloaded.body.profile.needsCompletion), false);
  assert.equal(reloaded.body.profile.email, snapshotRequester.email);
  for (const [field, expected] of Object.entries({
    firstName: "Different", middleName: "Online", lastName: "Person", suffix: "Jr.",
    contactNumber: "09178881111", dateOfBirth: "1980-05-06", gender: "Male", addressLine: "Saved address in Balayan",
    city: "Balayan", province: "Batangas", postalCode: "4213", isExistingHospitalPatient: true,
    hospitalPatientNumber: "Previous-001", lastHospitalVisitDate: "2025-04-02", previousHospitalDoctor: "Prior Doctor",
  })) assert.equal(reloaded.body.profile[field], expected, `saved signup field ${field} must survive reload`);
  const ambiguous = await request("/patient/record-claims/from-profile", snapshotToken, {});
  assert.equal(ambiguous.status, 409, JSON.stringify(ambiguous.body));
  assert.equal(ambiguous.body.details.code, "PATIENT_RECORD_MATCH_FOUND");
  assert.equal(ambiguous.body.details.candidates.length, 3);
  assert.ok(ambiguous.body.details.candidates.every(candidate =>
    candidate.matchReason === "NAME_DOB" && candidate.maskedName === "Different Person" &&
    snapshotTargets.some(target => target.id === candidate.id)));
  assert.equal(await prisma.patientRecordClaim.count({ where: { claimantUserId: snapshotRequester.id } }), 0);
  const snapshotTarget = ambiguous.body.details.candidates[0];
  assert.equal((await request("/patient/record-claims/from-profile", snapshotToken, { targetPatientId: randomUUID() })).status, 409,
    "the explicit selection must remain a current match to the saved identity");
  const fromSnapshot = await request("/patient/record-claims/from-profile", snapshotToken, { targetPatientId: snapshotTarget.id });
  assert.equal(fromSnapshot.status, 201, JSON.stringify(fromSnapshot.body));
  claimIds.push(fromSnapshot.body.claim.id);
  assert.equal(fromSnapshot.body.claim.status, "PENDING");
  assert.equal(fromSnapshot.body.claim.targetPatientId, snapshotTarget.id);
  const noticesAfterSnapshotSubmission = await prisma.notification.count({ where: linkNoticeWhere });
  const repeatedSnapshotRequest = await request("/patient/record-claims/from-profile", snapshotToken, {});
  assert.ok([200, 201].includes(repeatedSnapshotRequest.status), JSON.stringify(repeatedSnapshotRequest.body));
  assert.equal(repeatedSnapshotRequest.body.claim.id, fromSnapshot.body.claim.id);
  assert.equal(await prisma.patientRecordClaim.count({ where: { claimantUserId: snapshotRequester.id } }), 1);
  assert.equal(await prisma.notification.count({ where: linkNoticeWhere }), noticesAfterSnapshotSubmission,
    "repeating an existing request must not notify OPD reviewers again");
  const pendingProfileChange = await request("/patient/profile", snapshotToken, {
    ...signupDetails, needsCompletion: undefined, addressLine: "Changed current address",
  }, "PUT");
  assert.equal(pendingProfileChange.status, 200, JSON.stringify(pendingProfileChange.body));
  const submittedIdentity = await prisma.patientRecordClaim.findUniqueOrThrow({ where: { id: fromSnapshot.body.claim.id } });
  assert.equal(submittedIdentity.submittedFullName, "Different Online Person");
  const savedPending = await request(`/staff/record-links?search=${encodeURIComponent(snapshotRequester.email)}`, staffToken);
  assert.deepEqual(savedPending.body.items.filter(item => item.type === "ACCOUNT_CONNECTION").map(item => item.id), [fromSnapshot.body.claim.id]);
  await completeRequestWithCounterCode(staffToken, snapshotRequester, snapshotTarget.id, fromSnapshot.body.claim.id);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: snapshotRequester.id } })).pendingPatientProfile, null,
    "the shared counter-transfer path must clear the saved signup snapshot");
  const savedHistory = await request(`/staff/record-links?status=HISTORY&search=${encodeURIComponent(snapshotRequester.email)}`, staffToken);
  assert.equal(savedHistory.body.items[0].id, fromSnapshot.body.claim.id);
  assert.equal(savedHistory.body.items[0].status, "APPROVED");
  assert.equal((await request("/patient/record-claims/from-profile", snapshotToken, { firstName: "Forged" })).status, 400,
    "a connection request never accepts replacement identity");
  assert.ok(await prisma.patientRecordAccess.findUnique({ where: { patientId: snapshotTarget.id } }));
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: snapshotTarget.id } })).userId, snapshotTargets.find(row => row.id === snapshotTarget.id).userId, "previous record is preserved");
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { userId: snapshotRequester.id } })).id, savedSnapshot.id, "current profile is preserved");

  // More phone-only records than the lookup cap must not crowd out the exact identity.
  const sharedPhonePatients = [];
  for (let index = 0; index < 21; index += 1) {
    const account = await user(`SharedPhone${index}`, "PATIENT");
    const shared = await patient(account, "Shared");
    await prisma.patient.update({ where: { id: shared.id }, data: {
      contactNumber: "09175559999", contactNumberNormalized: "9175559999",
    } });
    sharedPhonePatients.push(shared);
  }
  const uniqueShell = await user("UniqueSavedCounter", "PATIENT");
  const uniquePatient = await patient(uniqueShell, "Unique");
  await prisma.patient.update({ where: { id: uniquePatient.id }, data: {
    contactNumber: "09175559999", contactNumberNormalized: "9175559999",
  } });
  const uniqueSignup = {
    needsCompletion: true, firstName: "Unique", lastName: "Fixture", dateOfBirth: "1990-01-01",
    contactNumber: "09175559999", addressLine: "Unique saved signup address", isExistingHospitalPatient: true,
  };
  const uniqueRequester = await user("UniqueSavedAccount", "PATIENT", { online: true });
  const uniqueToken = await token(uniqueRequester);
  const uniqueProfile = await request("/patient/profile", uniqueToken, uniqueSignup, "PUT");
  assert.equal(uniqueProfile.status, 200); patients.push(uniqueProfile.body.profile.id);
  assert.equal(uniqueProfile.body.profile.hasMatchingPreviousRecord, true);
  const noticesBeforeUniqueSubmission = await prisma.notification.count({ where: linkNoticeWhere });
  const phoneOnlySelection = await request("/patient/record-claims/from-profile", uniqueToken, {
    targetPatientId: sharedPhonePatients[0].id,
  });
  assert.equal(phoneOnlySelection.status, 409, JSON.stringify(phoneOnlySelection.body));
  assert.equal(phoneOnlySelection.body.details.code, "PATIENT_RECORD_MATCH_NOT_FOUND");
  assert.equal(await prisma.patientRecordClaim.count({ where: { claimantUserId: uniqueRequester.id } }), 0);
  assert.equal(await prisma.notification.count({ where: linkNoticeWhere }), noticesBeforeUniqueSubmission);
  const uniqueRequest = await request("/patient/record-claims/from-profile", uniqueToken, {});
  assert.equal(uniqueRequest.status, 201, JSON.stringify(uniqueRequest.body));
  assert.equal(uniqueRequest.body.claim.targetPatientId, uniquePatient.id,
    "one exact identity submits directly despite more than twenty shared-phone records");
  claimIds.push(uniqueRequest.body.claim.id);
  assert.equal(await prisma.patient.count({ where: { userId: uniqueRequester.id } }), 1);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { userId: uniqueRequester.id } })).id, uniqueProfile.body.profile.id);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: uniquePatient.id } })).userId, uniqueShell.id);
  assert.equal(await prisma.patientRecordAccess.count({ where: { userId: uniqueRequester.id } }), 0,
    "submitting the request must not grant access to the previous record");
  const uniquePending = await request(`/staff/record-links?status=PENDING&search=${encodeURIComponent(uniqueRequester.email)}`, staffToken);
  assert.equal(uniquePending.status, 200, JSON.stringify(uniquePending.body));
  assert.deepEqual(uniquePending.body.items.map(item => ({ id: item.id, status: item.status, patientId: item.claim.record.patientId })), [
    { id: uniqueRequest.body.claim.id, status: "PENDING", patientId: uniquePatient.id },
  ]);
  const uniqueSubmission = await prisma.auditTrail.findFirstOrThrow({ where: {
    actorUserId: uniqueRequester.id, action: "PATIENT_RECORD_CLAIM_SUBMITTED", entityId: uniqueRequest.body.claim.id,
  } });
  const uniqueNotices = await prisma.notification.findMany({ where: {
    deduplicationKey: { startsWith: `staff:record-link:${uniqueSubmission.id}:` },
  } });
  assert.deepEqual(uniqueNotices.map(notice => notice.userId).sort(), [staff.id, secondStaff.id].sort(),
    "the exact saved-profile request immediately notifies OPD reviewers");

  const unavailableRequester = await user("UnavailableSavedAccount", "PATIENT", { online: true });
  const unavailableToken = await token(unavailableRequester);
  const unavailableProfile = await request("/patient/profile", unavailableToken, uniqueSignup, "PUT");
  assert.equal(unavailableProfile.status, 200); patients.push(unavailableProfile.body.profile.id);
  const unavailableSnapshot = (await prisma.user.findUniqueOrThrow({ where: { id: unavailableRequester.id } })).pendingPatientProfile;
  await prisma.user.update({ where: { id: uniqueShell.id }, data: { status: "INACTIVE" } });
  const unavailableRequest = await request("/patient/record-claims/from-profile", unavailableToken, {});
  assert.equal(unavailableRequest.status, 409, JSON.stringify(unavailableRequest.body));
  assert.equal(unavailableRequest.body.details.code, "PATIENT_RECORD_MATCH_NOT_FOUND",
    "shared-phone records alone cannot create a saved-profile request");
  assert.equal(await prisma.patient.count({ where: { userId: unavailableRequester.id } }), 1);
  assert.equal(await prisma.patientRecordClaim.count({ where: { claimantUserId: unavailableRequester.id } }), 0);
  assert.deepEqual((await prisma.user.findUniqueOrThrow({ where: { id: unavailableRequester.id } })).pendingPatientProfile, unavailableSnapshot);
  const freshProfile = await request("/patient/profile", unavailableToken, {
    ...uniqueSignup, needsCompletion: undefined, firstName: "Fresh", lastName: "Online", dateOfBirth: "1984-02-03", contactNumber: "09176667777",
    addressLine: "Fresh patient address", isExistingHospitalPatient: false,
  }, "PUT");
  assert.equal(freshProfile.status, 200, JSON.stringify(freshProfile.body));

  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: unavailableRequester.id } })).pendingPatientProfile, null,
    "successful first Patient creation must clear any older signup snapshot");

  console.log("Unified inbox history, safe lookup, durable signup details, snapshot-only requests, notification deduplication and staff code completion passed.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  if (removedPermission) await prisma.rolePermission.create({ data: removedPermission });
  await prisma.patientAccountPairing.deleteMany({ where: { targetPatientId: { in: patients } } });
  await prisma.auditTrail.deleteMany({ where: { OR: [{ id: { in: auditIds } }, { action: "PATIENT_DUPLICATE_FLAG_REVIEWED", entityId: { in: auditIds } }] } });
  await prisma.patientRecordClaim.deleteMany({ where: { id: { in: claimIds } } });
  await prisma.patientRecordAccess.deleteMany({ where: { userId: { in: users } } });
  await prisma.patient.deleteMany({ where: { id: { in: patients } } });
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
}

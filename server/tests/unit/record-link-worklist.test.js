import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { approveRecordClaimSchema, recordClaimQuerySchema } from "../../src/common/validators/staffSchemas.js";
import { recordClaimMatchSchema, submitRecordClaimSchema } from "../../src/common/validators/patientSchemas.js";
import { completeAccountPairingSchema } from "../../src/common/validators/patientAccountPairingSchemas.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { findMyRecordClaimMatches, listRecordClaims, submitRecordClaim } = await import("../../src/services/patientRecordClaimService.js");
const { checkStaffNotifications, notifyRecordClaimSubmitted } = await import("../../src/services/staffNotificationService.js");
const { getRecordClaims } = await import("../../src/controllers/staffController.js");
const { createRecordClaim, getRecordClaimMatches } = await import("../../src/controllers/patientController.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");
const { patientRouter } = await import("../../src/routes/patientRoutes.js");
const { authenticate, requireReverification, requireCompletePatientProfile } = await import("../../src/middleware/auth.js");

function replace(t, object, key, implementation) {
  const original = object[key];
  const replacement = t.mock.fn(implementation);
  object[key] = replacement;
  t.after(() => { object[key] = original; });
  return replacement;
}

const submittedAt = new Date("2026-11-01T08:00:00.000Z");
function claim(overrides = {}) {
  return {
    id: randomUUID(), status: "PENDING", matchReason: "NAME_DOB", submittedAt,
    submittedFullName: "Maria Santos", submittedContactNumber: "09171234567",
    submittedDateOfBirth: new Date("1960-03-12"), reviewedAt: null,
    resolvedAt: null, reviewNote: null, reviewedBy: null,
    claimant: { id: randomUUID(), email: "maria@example.test", createdAt: submittedAt },
    target: {
      id: randomUUID(), firstName: "Maria", lastName: "Santos",
      contactNumber: "09171234567", dateOfBirth: new Date("1960-03-12"),
      createdAt: submittedAt, user: { accountOrigin: "STAFF_REGISTERED", status: "ACTIVE", firebaseUid: null },
      appointments: [{ appointmentDate: new Date("2026-10-01") }], _count: { appointments: 3 },
    },
    ...overrides,
  };
}

test("worklist parameters require bounded paging and preserve safe approval proof", () => {
  assert.equal(recordClaimQuerySchema.parse({ status: "HISTORY", pageSize: "10" }).pageSize, 10);
  for (const input of [{ pageSize: 0 }, { pageSize: 51 }, { pageSize: 1.5 }, { cursor: "x" }, { status: "ANY" }]) {
    assert.equal(recordClaimQuerySchema.safeParse(input).success, false);
  }
  assert.equal(approveRecordClaimSchema.safeParse({ reviewNote: "ID checked" }).success, false);
  assert.equal(approveRecordClaimSchema.safeParse({ pairingId: randomUUID(), physicalIdChecked: false }).success, false);
  assert.equal(submitRecordClaimSchema.safeParse({ targetPatientId: randomUUID() }).success, false);
  const expectedLegacyClaimId = randomUUID();
  assert.deepEqual(completeAccountPairingSchema.parse({ physicalIdChecked: true, expectedLegacyClaimId }), {
    physicalIdChecked: true, expectedLegacyClaimId,
  });
  assert.equal(completeAccountPairingSchema.safeParse({ physicalIdChecked: true, expectedLegacyClaimId: "invalid" }).success, false);
});

test("Pending filters before paging and returns both identities without changing patient records", async t => {
  const rows = Array.from({ length: 11 }, () => claim());
  const findMany = replace(t, prisma.patientRecordClaim, "findMany", async () => rows);
  let result;
  await getRecordClaims({ query: { status: "PENDING", pageSize: "10" } }, { json: value => { result = value; } });
  assert.equal(result.claims.length, 10);
  assert.equal(result.hasMore, true);
  assert.equal(JSON.parse(Buffer.from(result.nextCursor, "base64url")).id, rows[9].id);
  assert.equal(result.claims[0].claimant.email, "maria@example.test");
  assert.equal(result.claims[0].record.visitCount, 3);
  const query = findMany.mock.calls[0].arguments[0];
  assert.deepEqual(query.where, { NOT: { status: "DISMISSED", submittedFullName: null }, status: "PENDING" });
  assert.equal(query.take, 11);
  assert.deepEqual(query.orderBy, [{ submittedAt: "desc" }, { id: "desc" }]);
});

test("History keeps request decisions and reviewer identity while excluding dismissal-only matches", async t => {
  const reviewedAt = new Date("2026-11-02T08:00:00Z");
  const staffId = randomUUID();
  const findMany = replace(t, prisma.patientRecordClaim, "findMany", async () => [claim({
    status: "REJECTED", reviewedAt, resolvedAt: reviewedAt, reviewNote: "Physical ID does not match.",
    reviewedBy: { id: staffId, email: "staff@example.test", opdStaff: { firstName: "Ana", lastName: "Reyes" } },
  })]);
  const result = await listRecordClaims({ status: "HISTORY", pageSize: 10, search: "  Maria Santos  " });
  const query = findMany.mock.calls[0].arguments[0];
  assert.deepEqual(query.where.status, { in: ["APPROVED", "REJECTED", "DISMISSED"] });
  assert.deepEqual(query.where.NOT, { status: "DISMISSED", submittedFullName: null });
  assert.equal(query.where.AND.length, 2, "each search token narrows the same request set");
  assert.deepEqual(query.where.AND[0].OR[1], { claimant: { email: { contains: "Maria", mode: "insensitive" } } });
  assert.deepEqual(result.claims[0].reviewedBy, { userId: staffId, name: "Ana Reyes" });
  assert.equal(result.claims[0].reviewedAt, reviewedAt.toISOString());
  assert.equal(result.claims[0].resolvedAt, reviewedAt.toISOString());
  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);
  assert.ok(query.include.reviewedBy.select.opdStaff);
});

test("page continuation keeps status/search scope and breaks timestamp ties by id", async t => {
  const previous = claim();
  const cursor = Buffer.from(JSON.stringify({ version: 1, id: previous.id })).toString("base64url");
  const findFirst = replace(t, prisma.patientRecordClaim, "findFirst", async () => previous);
  const findMany = replace(t, prisma.patientRecordClaim, "findMany", async () => []);
  const result = await listRecordClaims({ status: "PENDING", search: "Maria", pageSize: 10, cursor });
  const scoped = findFirst.mock.calls[0].arguments[0].where.AND[0];
  const pageWhere = findMany.mock.calls[0].arguments[0].where;
  assert.deepEqual(scoped, pageWhere.AND[0]);
  assert.deepEqual(pageWhere.AND[1], { OR: [
    { submittedAt: { lt: previous.submittedAt } },
    { submittedAt: previous.submittedAt, id: { lt: previous.id } },
  ] });
  assert.deepEqual(result, { claims: [], hasMore: false, nextCursor: null });
});

test("History also serializes direct counter connections that never had a patient submission", async t => {
  replace(t, prisma.patientRecordClaim, "findMany", async () => [claim({
    status: "APPROVED", submittedFullName: null, submittedDateOfBirth: null,
    reviewedAt: submittedAt, reviewedBy: { id: "reviewer", email: "former-staff@example.test", opdStaff: null },
  })]);
  const result = await listRecordClaims({ status: "HISTORY", pageSize: 10 });
  assert.equal(result.claims[0].status, "APPROVED");
  assert.equal(result.claims[0].claimant.submitted, null);
  assert.equal(result.claims[0].record.name, "Maria Santos");
  assert.equal(result.claims[0].reviewedBy.name, "former-staff@example.test");
});

test("invalid and out-of-scope page cursors fail before reading another page", async t => {
  const findFirst = replace(t, prisma.patientRecordClaim, "findFirst", async () => null);
  const findMany = replace(t, prisma.patientRecordClaim, "findMany", async () => assert.fail("must not read rows"));
  for (const cursor of ["bad-token", Buffer.from(JSON.stringify({ version: 9, id: randomUUID() })).toString("base64url")]) {
    await assert.rejects(listRecordClaims({ pageSize: 10, cursor }), { statusCode: 400 });
  }
  assert.equal(findFirst.mock.calls.length, 0);
  await assert.rejects(listRecordClaims({ status: "HISTORY", pageSize: 10,
    cursor: Buffer.from(JSON.stringify({ version: 1, id: randomUUID() })).toString("base64url"),
  }), { statusCode: 400 });
  assert.equal(findMany.mock.calls.length, 0);
});

test("legacy staff list response remains compatible without paging", async t => {
  const findMany = replace(t, prisma.patientRecordClaim, "findMany", async () => []);
  let result;
  await getRecordClaims({ query: {} }, { json: value => { result = value; } });
  assert.deepEqual(result, { claims: [] });
  assert.equal(findMany.mock.calls[0].arguments[0].take, 100);
});

function submissionFixture(t, { ownsRecord = false, pending = false, matched = true, candidateCount = 1, role = "PATIENT", differentPerson = false } = {}) {
  const targetPatientId = randomUUID();
  const userId = randomUUID();
  const saved = claim({ targetPatientId });
  const input = { targetPatientId, firstName: "Maria", lastName: "Santos", contactNumber: "09171234567", dateOfBirth: new Date("1960-03-12") };
  const upsert = t.mock.fn(async () => saved);
  const findCandidates = t.mock.fn(async () => matched ? Array.from({ length: candidateCount }, (_, index) => ({
    id: index === 0 ? targetPatientId : randomUUID(), firstName: differentPerson ? "Private" : "Maria", lastName: differentPerson ? "Counterperson" : "Santos", dateOfBirth: input.dateOfBirth,
    contactNumber: input.contactNumber, contactNumberNormalized: "9171234567", createdAt: submittedAt, appointments: [],
  })) : []);
  const findStaff = t.mock.fn(async () => [{ userId: "staff-reviewer" }]);
  const notifications = t.mock.fn(async () => ({ count: 1 }));
  const eventId = randomUUID();
  const audit = t.mock.fn(async () => ({ id: eventId }));
  const transaction = replace(t, prisma, "$transaction", async operation => operation({
    $queryRaw: async () => [],
    user: { findUnique: async () => ({ id: userId, role: { code: role }, patient: ownsRecord ? { id: randomUUID() } : null }) },
    patientRecordClaim: { findFirst: async () => pending ? { id: randomUUID() } : null, upsert },
    patient: { findMany: findCandidates },
    oPDStaff: { findMany: findStaff },
    notification: { createMany: notifications },
    auditTrail: { create: audit },
  }));
  return { userId, saved, input, upsert, findCandidates, findStaff, notifications, audit, eventId, transaction };
}

test("explicit connection lookup validates identity, caps masked matches, and only audits the result count", async t => {
  const fixture = submissionFixture(t, { candidateCount: 5 });
  const { targetPatientId: _targetPatientId, ...identity } = fixture.input;
  assert.equal(recordClaimMatchSchema.safeParse(identity).success, true);
  assert.equal(recordClaimMatchSchema.safeParse({ ...identity, contactNumber: "123" }).success, false);
  assert.equal(recordClaimMatchSchema.safeParse({ ...identity, firstName: "Maria2" }).success, false);
  let result;
  await getRecordClaimMatches({ auth: { userId: fixture.userId }, body: { ...identity, claimantUserId: "forged", limit: 20 },
    ip: "127.0.0.1", get: () => "unit-test",
  }, { json: value => { result = value; } });
  assert.equal(result.candidates.length, 3);
  assert.deepEqual(Object.keys(result.candidates[0]).sort(), ["id", "maskedName", "contactNumberSuffix", "birthYear", "lastVisitMonth", "registeredOn", "matchReason"].sort());
  assert.equal(result.candidates[0].contactNumberSuffix, "4567");
  const query = fixture.findCandidates.mock.calls[0].arguments[0];
  assert.equal(query.where.recordClaims.none.claimantUserId, fixture.userId);
  assert.equal(query.where.user.accountOrigin, "STAFF_REGISTERED");
  const audit = fixture.audit.mock.calls[0].arguments[0].data;
  assert.equal(audit.action, "PATIENT_RECORD_MATCH_SURFACED");
  assert.deepEqual(audit.newValues, { resultCount: 3 });
  assert.equal(fixture.upsert.mock.calls.length, 0);
  assert.equal(fixture.notifications.mock.calls.length, 0);
});

test("explicit lookup with no match leaves patient profiles and claims uncreated", async t => {
  const fixture = submissionFixture(t, { matched: false });
  const result = await findMyRecordClaimMatches({ actorUserId: fixture.userId }, fixture.input);
  assert.deepEqual(result, []);
  assert.equal(fixture.upsert.mock.calls.length, 0);
  assert.equal(fixture.notifications.mock.calls.length, 0);
  assert.deepEqual(fixture.audit.mock.calls[0].arguments[0].data.newValues, { resultCount: 0 });
});

test("a phone-only lookup does not expose another patient's full name or birth date", async t => {
  const fixture = submissionFixture(t, { differentPerson: true });
  const [candidate] = await findMyRecordClaimMatches({ actorUserId: fixture.userId }, fixture.input);
  assert.equal(candidate.maskedName, "P•••• C••");
  assert.equal(candidate.matchReason, "PHONE");
  const disclosed = JSON.stringify(candidate);
  for (const privateValue of ["Private", "Counterperson", "1960-03-12", "09171234567"]) {
    assert.equal(disclosed.includes(privateValue), false);
  }
});

for (const [label, options, statusCode] of [
  ["an owned patient profile", { ownsRecord: true }, 409],
  ["a pending request", { pending: true }, 409],
  ["a personnel account", { role: "OPD_STAFF" }, 403],
]) {
  test(`explicit lookup rejects ${label} before disclosing or auditing candidates`, async t => {
    const fixture = submissionFixture(t, options);
    await assert.rejects(findMyRecordClaimMatches({ actorUserId: fixture.userId }, fixture.input), { statusCode });
    assert.equal(fixture.findCandidates.mock.calls.length, 0);
    assert.equal(fixture.audit.mock.calls.length, 0);
    assert.equal(fixture.upsert.mock.calls.length, 0);
  });
}

test("restored patient submission rematches identity and creates only an audited pending request", async t => {
  const fixture = submissionFixture(t);
  let result;
  let status;
  await createRecordClaim({ auth: { userId: fixture.userId }, body: { ...fixture.input, claimantUserId: "forged" },
    ip: "127.0.0.1", get: () => "unit-test",
  }, { status: value => { status = value; return { json: value => { result = value; } }; } });
  assert.equal(status, 201);
  assert.equal(result.claim.status, "PENDING");
  const query = fixture.findCandidates.mock.calls[0].arguments[0];
  assert.equal(query.where.user.accountOrigin, "STAFF_REGISTERED");
  assert.equal(query.where.user.firebaseUid, null);
  assert.equal(query.where.recordClaims.none.claimantUserId, fixture.userId);
  assert.equal(fixture.upsert.mock.calls[0].arguments[0].create.claimantUserId, fixture.userId);
  assert.equal(fixture.audit.mock.calls[0].arguments[0].data.action, "PATIENT_RECORD_CLAIM_SUBMITTED");
  assert.equal(fixture.transaction.mock.calls[0].arguments[1].isolationLevel, "Serializable");
  const notice = fixture.notifications.mock.calls[0].arguments[0];
  assert.equal(notice.data[0].userId, "staff-reviewer");
  assert.equal(notice.data[0].deduplicationKey, `staff:record-link:${fixture.eventId}:staff-reviewer`);
  assert.match(notice.data[0].message, /Patients > Record Links/);
  assert.ok(!notice.data[0].message.includes("maria@example.test"));
});

for (const [label, options] of [["an existing patient record", { ownsRecord: true }], ["a pending request", { pending: true }], ["a nonmatching target", { matched: false }]]) {
  test(`request submission rejects ${label} without changing ownership or writing notifications`, async t => {
    const fixture = submissionFixture(t, options);
    await assert.rejects(submitRecordClaim({ actorUserId: fixture.userId }, fixture.input), { statusCode: 409 });
    assert.equal(fixture.upsert.mock.calls.length, 0);
    assert.equal(fixture.notifications.mock.calls.length, 0);
  });
}

test("staff notification targets active OPD reviewers and does not create notices without recipients", async () => {
  let query;
  const count = await notifyRecordClaimSubmitted({
    oPDStaff: { findMany: async input => { query = input; return []; } },
    notification: { createMany: async () => assert.fail("no recipient means no notice") },
  }, { id: randomUUID() });
  assert.equal(count, 0);
  assert.equal(query.where.isActive, true);
  assert.equal(query.where.user.status, "ACTIVE");
  assert.equal(query.where.user.role.code, "OPD_STAFF");
  assert.equal(query.where.user.role.permissions.some.permission.code, "PATIENT_RECORD_CLAIM_REVIEW");
});

test("immediate and backfill notifications deduplicate each submission event, including a reused claim row", async () => {
  const claimId = randomUUID();
  const firstSubmission = { id: randomUUID(), entityId: claimId };
  const events = [firstSubmission];
  const keys = new Set();
  const noRows = { findMany: async () => [] };
  const database = {
    doctorSecretary: noRows,
    oPDStaff: { findMany: async () => [{ userId: "staff-reviewer" }] },
    appointment: noRows, paymentRecord: noRows, medicalRequest: noRows, priorityRequest: noRows,
    auditTrail: { findMany: async () => events },
    notification: {
      ...noRows,
      createMany: async ({ data, skipDuplicates }) => {
        assert.equal(skipDuplicates, true);
        let count = 0;
        for (const row of data) {
          if (!keys.has(row.deduplicationKey)) { keys.add(row.deduplicationKey); count += 1; }
        }
        return { count };
      },
    },
  };
  assert.equal(await notifyRecordClaimSubmitted(database, firstSubmission), 1);
  assert.equal(await checkStaffNotifications(database), 0, "backfill must not duplicate the immediate notice");
  assert.equal(await checkStaffNotifications(database), 0);
  const nextSubmission = { id: randomUUID(), entityId: claimId };
  events.push(nextSubmission);
  assert.equal(await notifyRecordClaimSubmitted(database, nextSubmission), 1, "a new submission event on the same claim gets its own notice");
  assert.equal(await checkStaffNotifications(database), 0);
  const backfillOnlySubmission = { id: randomUUID(), entityId: claimId };
  events.push(backfillOnlySubmission);
  assert.equal(await checkStaffNotifications(database), 1, "backfill still recovers a submission without an immediate notice");
  assert.equal(await checkStaffNotifications(database), 0);
  assert.equal(keys.size, 3);
  assert.ok(keys.has(`staff:record-link:${firstSubmission.id}:staff-reviewer`));
  assert.ok(keys.has(`staff:record-link:${nextSubmission.id}:staff-reviewer`));
});

test("staff list retains session authentication, OPD role and review permission without extra prompts", async t => {
  assert.ok(staffRouter.stack.some(layer => layer.handle === authenticate));
  const roleGuard = staffRouter.stack[1].handle;
  assert.throws(() => roleGuard({ auth: { role: "PATIENT" } }, {}, () => assert.fail("must deny")), { statusCode: 403 });
  assert.throws(() => roleGuard({ auth: { role: "DOCTOR" } }, {}, () => assert.fail("must deny")), { statusCode: 403 });
  const route = staffRouter.stack.find(layer => layer.route?.path === "/record-claims");
  assert.ok(!route.route.stack.some(layer => layer.handle === requireReverification));
  const permission = replace(t, prisma.rolePermission, "findFirst", async () => null);
  await assert.rejects(route.route.stack[0].handle({ auth: { role: "OPD_STAFF" } }, {}, () => assert.fail("must deny")), { statusCode: 403 });
  assert.equal(permission.mock.calls[0].arguments[0].where.permission.code, "PATIENT_RECORD_CLAIM_REVIEW");
  const submitIndex = patientRouter.stack.findIndex(layer => layer.route?.path === "/record-claims" && layer.route.methods.post);
  const gateIndex = patientRouter.stack.findIndex(layer => layer.handle === requireCompletePatientProfile);
  assert.ok(submitIndex < gateIndex, "a patient without a record can submit a request");
  const submission = patientRouter.stack[submitIndex].route.stack;
  assert.equal(submission.length, 2, "submission retains the account rate limiter and handler");
  assert.equal(submission[1].handle, createRecordClaim);
  const lookupIndex = patientRouter.stack.findIndex(layer => layer.route?.path === "/record-claims/matches");
  assert.ok(lookupIndex < gateIndex, "lookup is available before a patient profile exists");
  const lookup = patientRouter.stack[lookupIndex].route.stack;
  assert.equal(lookup.length, 2);
  assert.equal(lookup[0].handle, submission[0].handle, "lookup and submission share the account rate limiter");
  assert.equal(lookup[1].handle, getRecordClaimMatches);
});

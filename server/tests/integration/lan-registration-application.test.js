import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createRegistrationApplication } from "../../src/clinic-outage/application/registrations.js";
import { createRegistrationReview } from "../../src/clinic-outage/application/registrationReview.js";
import { createCloudSync } from "../../src/clinic-outage/sync.js";
import { setTimeout as delay } from "node:timers/promises";

const patient = { firstName: "Synthetic", lastName: "ImportOnly", dateOfBirth: "1990-01-01", contactNumber: "09179999999", addressLine: "Synthetic import address" };
async function save(x, fields = {}) {
  return x.command("staff", { action: "SAVE_REGISTRATION_DRAFT", operationId: randomUUID(), expectedRevision: (await x.snapshot("staff")).revision,
    expectedDraftVersion: "0", patient, ...fields });
}
async function connect(x) { x.cloudOnline(true); await x.tick(); }
const counts = async x => Object.fromEntries(await Promise.all(["patient", "appointment", "queue", "paymentRecord", "patientAccountPairing", "patientRecordClaim"]
  .map(async table => [table, await x.cloud.prisma[table].count()])));

test("complete sealed draft revisions create exactly one patient, preserve attribution and never create a visit or invitation", async () => {
  const x = await createQueueFixture();
  try {
    const one = await save(x), two = await save(x, { draftId: one.result.draftId, expectedDraftVersion: "1", patient: { ...patient, addressLine: "Corrected final draft address" } });
    const f = syncFixture(x), apply = createRegistrationApplication({ database: x.cloud.prisma, storage: f.storage }), before = await counts(x);
    await f.service.submit(f.request(await f.rows()));
    assert.deepEqual(await apply(x.expected), { waiting: true }); assert.deepEqual(await counts(x), before);
    await connect(x);
    assert.equal(await x.cloud.prisma.lanEpochSeal.count(), 1);
    const automatic = createCloudSync({ database: x.cloud.prisma, signer: x.f.signer, storage: f.storage, now: () => x.at, onStored: apply });
    await automatic.submit(f.request(await f.rows()));
    const deadline = Date.now() + 10000;
    while (!await x.cloud.prisma.lanApplicationMapping.count()) { assert.ok(Date.now() < deadline); await delay(25); }
    await Promise.all([apply(x.expected), apply(x.expected)]);
    const mappings = await x.cloud.prisma.lanApplicationMapping.findMany(); assert.equal(mappings.length, 2);
    assert.equal(new Set(mappings.map(row => row.canonicalId)).size, 1);
    const created = await x.cloud.prisma.patient.findUniqueOrThrow({ where: { id: mappings[0].canonicalId }, include: { user: true } });
    assert.equal(created.addressLine, "Corrected final draft address"); assert.equal(created.user.firebaseUid, null); assert.equal(created.user.accountOrigin, "STAFF_REGISTERED");
    const after = await counts(x); assert.equal(after.patient, before.patient + 1);
    for (const table of ["appointment", "queue", "paymentRecord", "patientAccountPairing", "patientRecordClaim"]) assert.equal(after[table], before[table]);
    const audit = await x.cloud.prisma.auditTrail.findFirstOrThrow({ where: { action: "LAN_REGISTRATION_APPLIED" } });
    assert.equal(audit.actorUserId, x.actors.staff.userId); assert.equal(audit.newValues.operationId, two.result.operationId ?? (await f.rows())[1].operationId);
    const works = await x.cloud.prisma.lanOperationReceipt.findMany({ orderBy: { sequence: "asc" }, include: { work: true } });
    assert.equal(works[0].work.state, "RESOLVED"); assert.equal(works[1].work.state, "APPLIED");
    assert.equal((await x.lifecycle.status(x.expected)).state, "SEALED");
  } finally { await x.close(); }
});

test("authorized review can close a duplicate draft without linking or merging an existing patient", async () => {
  const x = await createQueueFixture();
  try {
    await save(x, { patient: { ...patient, firstName: "Synthetic", lastName: "Queue0" } });
    const f = syncFixture(x), before = await counts(x); await f.service.submit(f.request(await f.rows())); await connect(x);
    await createRegistrationApplication({ database: x.cloud.prisma, storage: f.storage })(x.expected);
    const receipt = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow(), review = createRegistrationReview({ database: x.cloud.prisma, storage: f.storage, now: () => x.at });
    const actor = { userId: x.actors.staff.userId, clerkSessionId: x.actors.staff.clerkSessionId }, detail = await review.detail(actor, receipt.id);
    const input = { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, candidatesHash: detail.candidatesHash,
      decision: "CLOSE_WITHOUT_IMPORT", reason: "Synthetic duplicate retained without import", confirmed: true };
    await assert.rejects(review.decide({ ...actor, clerkSessionId: "other-session" }, receipt.id, input), error => error.statusCode === 403);
    const result = await review.decide(actor, receipt.id, input); assert.deepEqual(result, { state: "RESOLVED", patientId: null });
    assert.deepEqual(await review.decide(actor, receipt.id, input), result); assert.deepEqual(await counts(x), before);
    assert.equal(await x.cloud.prisma.lanApplicationMapping.count(), 0); assert.equal(await x.cloud.prisma.lanReviewOutcome.count(), 1);
  } finally { await x.close(); }
});

test("possible duplicates require current OPD review and exact evidence; a confirmed distinct patient is imported once without merging", async () => {
  const x = await createQueueFixture();
  try {
    await save(x, { patient: { ...patient, firstName: "Synthetic", lastName: "Queue0", contactNumber: "09170000100" } });
    const f = syncFixture(x), before = await counts(x);
    await f.service.submit(f.request(await f.rows())); await connect(x);
    await createRegistrationApplication({ database: x.cloud.prisma, storage: f.storage })(x.expected);
    const receipt = await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow({ include: { work: true } }); assert.equal(receipt.work.state, "REVIEW");
    const bytes = Buffer.from(receipt.encryptedEnvelope), review = createRegistrationReview({ database: x.cloud.prisma, storage: f.storage, now: () => x.at });
    const actor = { userId: x.actors.staff.userId, clerkSessionId: x.actors.staff.clerkSessionId };
    await assert.rejects(review.detail({ userId: x.actors.secretary.userId, clerkSessionId: x.actors.secretary.clerkSessionId }, receipt.id), error => error.statusCode === 403);
    const detail = await review.detail(actor, receipt.id); assert.ok(detail.candidates.length);
    const input = { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, candidatesHash: detail.candidatesHash,
      decision: "CREATE_DISTINCT_PATIENT", reason: "Synthetic verified separate person at counter", confirmed: true };
    await assert.rejects(review.decide(actor, receipt.id, { ...input, candidatesHash: "f".repeat(64) }));
    const result = await review.decide(actor, receipt.id, input); assert.equal(result.state, "APPLIED");
    assert.notEqual(result.patientId, detail.candidates[0].patientId);
    assert.deepEqual(await review.decide(actor, receipt.id, input), result);
    await assert.rejects(review.decide(actor, receipt.id, { ...input, reason: "Changed evidence under same identity" }));
    assert.equal(await x.cloud.prisma.lanReviewOutcome.count(), 1); assert.equal((await counts(x)).patient, before.patient + 1);
    assert.deepEqual(Buffer.from((await x.cloud.prisma.lanOperationReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).encryptedEnvelope), bytes);
  } finally { await x.close(); }
});

test("incomplete uploads and unavailable original permission preserve drafts without official patients", async () => {
  const x = await createQueueFixture();
  try {
    await save(x); await save(x, { patient: { ...patient, lastName: "AnotherDraft" } });
    const f = syncFixture(x), rows = await f.rows(), apply = createRegistrationApplication({ database: x.cloud.prisma, storage: f.storage }), before = await counts(x);
    await connect(x); await f.service.submit(f.request([rows[0]]));
    assert.deepEqual(await apply(x.expected), { waiting: true }); assert.deepEqual(await counts(x), before);
    await x.cloud.prisma.lanPreparation.update({ where: { id: rows[1].grantId }, data: { revokedAt: new Date(x.at + 1) } });
    await f.service.submit(f.request([rows[1]])); await apply(x.expected);
    assert.deepEqual(await counts(x), before); assert.equal(await x.cloud.prisma.lanApplicationMapping.count(), 0);
    assert.equal(await x.cloud.prisma.lanApplicationWork.count({ where: { state: "REVIEW" } }), 2);
  } finally { await x.close(); }
});

test("patient creation, mapping, audit and application state roll back together on storage failure", async () => {
  const x = await createQueueFixture();
  try {
    await save(x); const f = syncFixture(x), before = await counts(x);
    await f.service.submit(f.request(await f.rows())); await connect(x);
    let reached = false;
    const database = x.cloud.prisma.$extends({ query: { lanApplicationMapping: { async create({ args, query }) { reached = true; await query(args); throw new Error("Synthetic mapping storage failure"); } } } });
    await assert.rejects(createRegistrationApplication({ database, storage: f.storage })(x.expected)); assert.equal(reached, true);
    assert.deepEqual(await counts(x), before); assert.equal(await x.cloud.prisma.lanApplicationMapping.count(), 0);
    assert.equal((await x.cloud.prisma.lanApplicationWork.findFirstOrThrow()).state, "RECEIVED");
  } finally { await x.close(); }
});

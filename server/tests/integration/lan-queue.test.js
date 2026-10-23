import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { canonical, hash, decryptStorage } from "../../src/lan/security/envelopes.js";
import { orderQueueBoard } from "../../../shared/queueOrder.js";

const conflict = error => error.statusCode === 409;
const commandFor = (revision, action, data = {}) => ({ operationId: randomUUID(), expectedRevision: String(revision), action, ...data });

test("prepared devices share serialized queue numbers, recover exact operations, and enforce mounted online roles", async () => {
  const x = await createQueueFixture();
  try {
    const initial = await x.snapshot(); assert.equal(initial.revision, "0"); assert.equal(initial.session.lastIssuedNumber, 1);
    assert.equal((await x.snapshot("doctor")).entries.length, 1); assert.equal((await x.snapshot("staff")).entries.length, 1);
    const attempted = [commandFor(0, "ARRIVE", { appointmentId: x.arrivalIds[0] }), commandFor(0, "ARRIVE", { appointmentId: x.arrivalIds[1] })];
    const results = await Promise.allSettled([x.command("secretary", attempted[0]), x.command("staff", attempted[1])]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.filter(result => result.status === "rejected" && conflict(result.reason)).length, 1);
    assert.equal(await x.local.prisma.localOperation.count(), 1); assert.equal(await x.local.prisma.localQueueCommand.count(), 1);
    const winner = results.findIndex(result => result.status === "fulfilled"), actor = winner ? "staff" : "secretary", winning = results[winner].value;
    assert.equal(winning.result.queueNumber, 2);
    assert.deepEqual(await x.command(actor, attempted[winner]), winning);
    const query = { operationId: attempted[winner].operationId, payloadHash: hash(canonical(attempted[winner])) };
    assert.deepEqual(await x.operation(actor, query), winning); // Lost-response recovery never repeats the mutation.
    await assert.rejects(x.command(actor, { ...attempted[winner], appointmentId: x.arrivalIds[2] }), conflict);
    await assert.rejects(x.operation("secretary2", query), conflict);
    assert.deepEqual(await x.operation(actor, { operationId: randomUUID(), payloadHash: "a".repeat(64) }), { state: "UNKNOWN" });
    let snapshot = await x.snapshot();
    const retry = commandFor(snapshot.revision, "ARRIVE", { appointmentId: attempted[1 - winner].appointmentId });
    await x.command("staff", retry); snapshot = await x.snapshot();
    await x.command("secretary2", commandFor(snapshot.revision, "ARRIVE", { appointmentId: x.arrivalIds[2] }));
    snapshot = await x.snapshot(); assert.deepEqual(snapshot.entries.map(entry => entry.queueNumber), [1, 2, 3, 4]);
    const count = await x.local.prisma.localOperation.count(), firstEntry = snapshot.entries[0].id;
    for (const name of ["doctor", "staff"]) await assert.rejects(x.command(name, commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: firstEntry, status: "CALLED" })), error => error.statusCode === 403);
    await assert.rejects(x.command("doctor", commandFor(snapshot.revision, "WALK_IN", { patientId: x.walkInPatientId, scheduleId: x.scheduleId, startTime: "10:00", endTime: "10:15", reasonForVisit: "Synthetic" })), error => error.statusCode === 403);
    await assert.rejects(x.command("secretary", commandFor("0", "SESSION_STATUS", { status: "PAUSED" })), conflict);
    await assert.rejects(x.command("secretary", commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: firstEntry, status: "COMPLETED" })));
    assert.equal(await x.local.prisma.localOperation.count(), count);
    assert.equal(await x.local.prisma.localQueueCommand.count(), count);
    const calls = await Promise.allSettled([x.command("secretary", commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: snapshot.entries[0].id, status: "CALLED" })),
      x.command("secretary2", commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: snapshot.entries[1].id, status: "CALLED" }))]);
    assert.equal(calls.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(calls.filter(result => result.status === "rejected" && conflict(result.reason)).length, 1);
    snapshot = await x.snapshot();
    const active = snapshot.entries.find(entry => entry.status === "CALLED");
    const serve = await Promise.allSettled([x.command("secretary", commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: active.id, status: "SERVING" })),
      x.command("secretary2", commandFor(snapshot.revision, "QUEUE_STATUS", { entryId: active.id, status: "SERVING" }))]);
    assert.equal(serve.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(serve.filter(result => result.status === "rejected" && conflict(result.reason)).length, 1);
    assert.equal(await x.local.prisma.localQueueEntry.count({ where: { status: { in: ["CALLED", "SERVING"] } } }), 1);
  } finally { await x.close(); }
});

test("local board preserves priority lanes, one called patient, pause rules and encrypted existing-patient walk-ins", async () => {
  const x = await createQueueFixture();
  try {
    const run = async (action, data = {}, actor = "secretary") => x.command(actor, commandFor((await x.snapshot()).revision, action, data));
    for (const appointmentId of x.arrivalIds) await run("ARRIVE", { appointmentId });
    let snapshot = await x.snapshot(), priorityEntry = snapshot.entries.at(-1).id;
    await run("PRIORITY_REQUEST", { entryId: priorityEntry, category: "PERSON_WITH_DISABILITY" });
    await run("PRIORITY_REVIEW", { entryId: priorityEntry, decision: "APPROVED", note: "Synthetic physical proof checked" });
    snapshot = await x.snapshot(); assert.deepEqual(snapshot.entries.map(entry => entry.queueNumber), [1, 2, 4, 3]);
    const expected = orderQueueBoard(snapshot.entries.map(entry => ({ ...entry, appointment: { bookingPath: entry.bookingPath, startTime: entry.startTime }, priorityRequest: entry.priority })));
    assert.deepEqual(snapshot.entries.map(entry => entry.id), expected.map(entry => entry.id));
    const first = snapshot.entries[0].id, second = snapshot.entries[1].id;
    await run("QUEUE_STATUS", { entryId: first, status: "CALLED" });
    await assert.rejects(run("QUEUE_STATUS", { entryId: second, status: "CALLED" }), conflict);
    await run("SESSION_STATUS", { status: "PAUSED" });
    await run("QUEUE_STATUS", { entryId: first, status: "SERVING" });
    await assert.rejects(run("ARRIVE", { appointmentId: x.arrivalIds[0] }), conflict);
    await run("QUEUE_STATUS", { entryId: first, status: "CANCELLED" });
    assert.equal((await x.snapshot()).session.currentlyServingNumber, null);
    await assert.rejects(run("QUEUE_STATUS", { entryId: second, status: "CALLED" }), conflict);
    await run("SESSION_STATUS", { status: "OPEN" });
    const reason = "SYNTHETIC PRIVATE VISIT REASON", visit = await run("WALK_IN", { patientId: x.walkInPatientId, scheduleId: x.scheduleId,
      startTime: "10:00", endTime: "10:15", reasonForVisit: reason }, "staff");
    assert.equal(visit.result.queueNumber, 5);
    await assert.rejects(run("WALK_IN", { patientId: x.walkInPatientId, scheduleId: x.scheduleId, startTime: "10:20", endTime: "10:35", reasonForVisit: reason }), conflict);
    await assert.rejects(run("WALK_IN", { patientId: randomUUID(), scheduleId: x.scheduleId, startTime: "10:20", endTime: "10:35", reasonForVisit: reason }), conflict);
    const storedVisit = await x.local.prisma.localClinicVisit.findFirstOrThrow({ where: { id: visit.result.visitId } });
    const operation = await x.local.prisma.localOperation.findFirstOrThrow({ where: { id: (await x.local.prisma.localQueueCommand.findFirstOrThrow({ where: { result: { path: ["visitId"], equals: storedVisit.id } } })).operationId } });
    assert.equal(Buffer.from(storedVisit.encryptedDetails).includes(Buffer.from(reason)), false);
    assert.equal(Buffer.from(operation.encryptedPayload).includes(Buffer.from(reason)), false);
    const key = x.queueOptions.storage.keys.get(storedVisit.keyId);
    assert.equal(JSON.parse(decryptStorage(storedVisit.encryptedDetails, key, `LOCAL_VISIT:${x.f.scopeId}:1:${storedVisit.id}`)).reasonForVisit, reason);
    const retained = JSON.parse(decryptStorage(operation.encryptedPayload, key, `LOCAL_OPERATION:${operation.id}`));
    assert.equal(retained.command.reasonForVisit, reason);
    const count = await x.local.prisma.localOperation.count();
    const receipt = await x.local.prisma.localQueueCommand.findFirstOrThrow();
    const owner = (await x.local.prisma.localOperation.findUniqueOrThrow({ where: { id: receipt.operationId }, include: { grant: true } })).grant;
    const ownerName = Object.keys(x.actors).find(name => x.actors[name].userId === owner.userId && x.actors[name].deviceId === owner.deviceId);
    await x.lifecycle.seal(x.expected);
    assert.deepEqual(await x.operation(ownerName, { operationId: receipt.operationId, payloadHash: receipt.payloadHash }), { state: "COMMITTED", result: receipt.result });
    await assert.rejects(x.snapshot()); await assert.rejects(run("SESSION_STATUS", { status: "PAUSED" }));
    assert.equal(await x.local.prisma.localOperation.count(), count);
  } finally { await x.close(); }
});

test("journal failure, lease loss, newer epochs and expiry after a lock wait never commit queue changes", async () => {
  const x = await createQueueFixture();
  try {
    const initial = await x.snapshot(), make = () => commandFor(initial.revision, "ARRIVE", { appointmentId: x.arrivalIds[0] });
    const broken = x.withDatabase(x.local.prisma.$extends({ query: { localOperation: { create() { throw new Error("Synthetic journal storage failure"); } } } }));
    const command = make(), request = await x.proof("secretary", "/api/lan/v1/queue/command", command, broken.access);
    await assert.rejects(broken.queue.command(request, command), /journal storage failure/);
    assert.equal((await x.snapshot()).revision, initial.revision);
    assert.equal(await x.local.prisma.localQueueEntry.count(), 1); assert.equal(await x.local.prisma.localQueueCommand.count(), 0);
    assert.equal(await x.local.prisma.localOperation.count(), 0);
    const losing = x.withDatabase(x.local.prisma.$extends({ query: { localQueueEntry: { async create({ args, query }) { const row = await query(args); x.health(false); return row; } } } }));
    const leaseCommand = make(), leaseRequest = await x.proof("secretary", "/api/lan/v1/queue/command", leaseCommand, losing.access);
    await assert.rejects(losing.queue.command(leaseRequest, leaseCommand), conflict);
    x.health(true); assert.equal((await x.snapshot()).revision, initial.revision); assert.equal(await x.local.prisma.localOperation.count(), 0);
    const scope = await x.local.prisma.localScope.findUniqueOrThrow({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } });
    await x.local.prisma.localScope.create({ data: { ...scope, epoch: 2n, state: "BLOCKED", journalSequence: 0n } });
    await assert.rejects(x.snapshot());
    // Retain the newer scope; no test erases ownership evidence. A separate
    // synthetic fixture below exercises expiry independently.
    assert.equal(await x.local.prisma.localOperation.count(), 0);
  } finally { await x.close(); }
  const y = await createQueueFixture();
  try {
    const initial = await y.snapshot(), command = commandFor(initial.revision, "ARRIVE", { appointmentId: y.arrivalIds[0] });
    const request = await y.proof("secretary", "/api/lan/v1/queue/command", command);
    await y.local.client.query("BEGIN"); await y.local.client.query("SELECT pg_advisory_xact_lock(636154341583::bigint)");
    let outcome;
    try {
      outcome = y.queue.command(request, command).then(value => ({ value }), error => ({ error }));
      const deadline = Date.now() + 2000;
      while (!(await y.local.client.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) AS waiting")).rows[0].waiting) {
        assert.ok(Date.now() < deadline, "the command must wait on actual database ownership lock"); await new Promise(resolve => setTimeout(resolve, 10));
      }
      y.time(y.actors.secretary.bound.expiresAt);
    } finally { await y.local.client.query("ROLLBACK"); }
    assert.ok((await outcome).error); assert.equal(await y.local.prisma.localOperation.count(), 0);
    assert.equal(await y.local.prisma.localQueueCommand.count(), 0); assert.equal(await y.local.prisma.localQueueEntry.count(), 1);
    assert.equal((await y.local.prisma.localQueueState.findFirstOrThrow()).revision, 0n);
  } finally { await y.close(); }
});

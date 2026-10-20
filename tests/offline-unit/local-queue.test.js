import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import test from "node:test";
import { createInitialQueueState, orderLocalQueue, planLocalQueueTransition, commitLocalQueueAction } from "../../client/src/offline/secretary/localQueue.js";
import { orderQueueBoard } from "../../shared/queueOrder.js";
import { offlineCapturePayloadSchemas } from "../../server/src/common/validators/offlineCaptureSchemas.js";

globalThis.crypto ??= webcrypto;
const at = "2026-10-19T01:00:00.000Z";
const later = (seconds) => new Date(Date.parse(at) + seconds * 1000).toISOString();

function fixture({ queueCount = 2 } = {}) {
  const ownerUserId = randomUUID();
  const deviceId = randomUUID();
  const grantId = randomUUID();
  const claimId = randomUUID();
  const doctorId = randomUUID();
  const queueSessionId = randomUUID();
  const patients = Array.from({ length: 6 }, () => ({ id: randomUUID() }));
  const visits = Array.from({ length: queueCount }, (_, index) => ({ id: randomUUID(), patientId: patients[index].id,
    doctorId, bookingPath: "SCHEDULE", startTime: "09:00", updatedAt: at }));
  const queue = visits.map((visit, index) => ({ id: randomUUID(), patientId: visit.patientId,
    appointmentId: visit.id, queueNumber: index + 11, status: "WAITING", updatedAt: at,
    priority: index === 1 ? { status: "APPROVED" } : null }));
  const clinicDate = "2026-10-19";
  const snapshot = { manifest: { generatedAt: at, identity: { role: "DOCTOR_SECRETARY", ownerUserId,
    deviceId, grantId, doctorId, queueSessionId, clinicDate } }, sections: {
    clinic: [{ queueSession: { id: queueSessionId, status: "OPEN" } }], patients, visits, queue,
  } };
  const session = { identity: { ownerUserId, deviceId }, role: "DOCTOR_SECRETARY", actionKinds: ["queue.history"],
    grantId, claimId, doctorId, queueSessionId, clinicDate, scope: { patientIds: patients.map((patient) => patient.id) } };
  return { snapshot, session, patients, visits, queue };
}

test("prepared scope and matching secretary claim are required", () => {
  const f = fixture();
  const state = createInitialQueueState(f.snapshot, f.session);
  assert.equal(state.turns[0].officialNumber, 11);
  assert.equal(state.turns[0].localConsultationId, f.queue[0].id);
  assert.equal(state.snapshotGeneratedAt, at);
  assert.throws(() => createInitialQueueState(f.snapshot, { ...f.session, role: "DOCTOR" }));
  assert.throws(() => createInitialQueueState(f.snapshot, { ...f.session, claimId: null }));
  assert.throws(() => createInitialQueueState(f.snapshot, { ...f.session, scope: { patientIds: [] } }));
  assert.throws(() => createInitialQueueState({ ...f.snapshot, sections: { ...f.snapshot.sections,
    queue: [{ ...f.queue[0], patientId: randomUUID() }] } }, f.session));
});

test("local call, serve, finish, skip and recall preserve ordered event history", () => {
  const f = fixture();
  let state = createInitialQueueState(f.snapshot, f.session);
  const first = state.turns[0].localConsultationId;
  const second = state.turns[1].localConsultationId;
  const step = (type, localConsultationId, seconds) => {
    const planned = planLocalQueueTransition(state, f.snapshot, f.session, { type, localConsultationId }, later(seconds));
    if (!planned.unchanged) state = { ...planned.nextState,
      turns: planned.nextState.turns.map((turn) => turn.localConsultationId === localConsultationId
        ? { ...turn, historyHash: "a".repeat(64) } : turn) };
    return planned;
  };
  const called = step("CALL", first, 1);
  assert.equal(called.payload.events[0].type, "CALLED");
  assert.doesNotThrow(() => offlineCapturePayloadSchemas["queue.history"].parse(called.payload));
  assert.equal(step("CALL", first, 2).unchanged, true);
  const serving = step("SERVE", first, 3);
  assert.equal(serving.payload.baseRevision, 1);
  assert.equal(serving.payload.baseHistoryHash, "a".repeat(64));
  assert.deepEqual(serving.payload.events.map((event) => event.sequence), [1, 2]);
  step("CALL", second, 4);
  assert.throws(() => step("SERVE", second, 4));
  assert.equal(step("FINISH", first, 5).nextState.turns[0].status, "FINISHED");
  assert.equal(step("FINISH", first, 6).unchanged, true);
  step("SKIP", second, 7);
  assert.throws(() => planLocalQueueTransition(state, f.snapshot, f.session,
    { type: "REGISTER", patientId: f.patients[1].id }, later(7)));
  assert.equal(step("CALL", second, 8).payload.events.at(-1).type, "CALLED");
  assert.equal(step("SERVE", second, 9).nextState.turns[1].status, "SERVING");
  assert.throws(() => step("FINISH", second, 8));
  assert.equal(state.turns[0].status, "FINISHED");
  assert.equal(state.turns[1].events.length, 4);
});

test("only prepared existing patients receive distinct temporary labels; official numbers stay fixed", () => {
  const f = fixture();
  let state = createInitialQueueState(f.snapshot, f.session);
  const register = (patientId, seconds) => {
    const planned = planLocalQueueTransition(state, f.snapshot, f.session, { type: "REGISTER", patientId }, later(seconds));
    state = planned.nextState;
    return planned;
  };
  assert.throws(() => register(randomUUID(), 1));
  assert.throws(() => planLocalQueueTransition(state, f.snapshot, f.session,
    { type: "REGISTER", patientId: f.patients[2].id, firstName: "Unsynced" }, later(1)));
  const one = register(f.patients[2].id, 2);
  assert.doesNotThrow(() => offlineCapturePayloadSchemas["queue.history"].parse(one.payload));
  assert.equal(one.payload.provisionalLabel, "Temporary 1");
  assert.equal(one.payload.appointmentId, null);
  assert.equal(one.payload.queueEntryId, null);
  assert.equal(one.payload.events[0].type, "REGISTERED");
  assert.throws(() => register(f.patients[2].id, 3));
  assert.equal(register(f.patients[3].id, 4).payload.provisionalLabel, "Temporary 2");
  assert.deepEqual(state.turns.slice(0, 2).map((turn) => turn.officialNumber), [11, 12]);
  assert.deepEqual(state.turns.slice(2).map((turn) => turn.officialNumber), [null, null]);
});

test("offline ordering uses the exact shared online priority and lane policy", () => {
  const f = fixture({ queueCount: 4 });
  f.queue[3].priority = { status: "APPROVED" };
  const state = createInitialQueueState(f.snapshot, f.session);
  const ordered = orderLocalQueue(state);
  const onlineShape = state.turns.map((turn) => ({ id: turn.localConsultationId, queueNumber: turn.officialNumber,
    status: turn.status, priorityRequest: turn.priorityStatus ? { status: turn.priorityStatus } : null,
    appointment: { bookingPath: turn.bookingPath, startTime: turn.startTime } }));
  assert.deepEqual(ordered.map((row) => row.id), orderQueueBoard(onlineShape).map((row) => row.id));
  assert.deepEqual(ordered.map((row) => row.officialNumber), [11, 13, 12, 14]);
});

test("failed commit never advances the turn or outbox, and a retry adds one event", async () => {
  const f = fixture();
  let durable = null;
  const captures = [];
  const session = { ...f.session, checkAccess: async () => {}, readQueueState: async () => durable,
    commitQueueCapture: async (action, nextState) => {
      if (!durable) throw new Error("Storage failed");
      captures.push(action);
      durable = nextState;
    } };
  const writer = { owner: randomUUID() };
  const input = { type: "CALL", localConsultationId: f.queue[0].id };
  await assert.rejects(commitLocalQueueAction(session, f.snapshot, writer, input, { now: () => new Date(later(1)) }));
  assert.equal(durable, null);
  assert.equal(captures.length, 0);
  durable = createInitialQueueState(f.snapshot, session);
  const result = await commitLocalQueueAction(session, f.snapshot, writer, input, { now: () => new Date(later(1)) });
  assert.equal(result.state.turns[0].events.length, 1);
  assert.equal(captures.length, 1);
  const duplicate = await commitLocalQueueAction(session, f.snapshot, writer, input, { now: () => new Date(later(2)) });
  assert.equal(duplicate.unchanged, true);
  assert.equal(duplicate.saved, false);
  assert.equal(captures.length, 1);
});

test("capture timestamps use the verified vault clock when the wall clock lags", async () => {
  const f = fixture();
  let durable = createInitialQueueState(f.snapshot, f.session);
  const session = { ...f.session, checkAccess: async () => later(10), readQueueState: async () => durable,
    commitQueueCapture: async (action, nextState) => { durable = nextState; assert.equal(action.capturedAt, later(10)); } };
  const result = await commitLocalQueueAction(session, f.snapshot, { owner: randomUUID() },
    { type: "REGISTER", patientId: f.patients[2].id }, { now: () => new Date(later(-5)) });
  assert.equal(result.state.turns.at(-1).events[0].occurredAt, later(10));
});

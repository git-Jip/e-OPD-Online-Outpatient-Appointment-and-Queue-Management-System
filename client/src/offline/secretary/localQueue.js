import { orderQueueBoard } from "../../../../shared/queueOrder.js";
import { offlineActionDigest, offlinePayloadDigest } from "../actionQueue.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const transitions = Object.freeze({
  WAITING: { CALL: "CALLED", SKIP: "SKIPPED" },
  CALLED: { SERVE: "SERVING", SKIP: "SKIPPED" },
  SKIPPED: { CALL: "CALLED" },
  SERVING: { FINISH: "FINISHED" },
});
const eventType = Object.freeze({ CALL: "CALLED", SERVE: "SERVING", SKIP: "SKIPPED", FINISH: "FINISHED" });

function fail(message) { throw new Error(message); }
const clinicTime = (iso) => new Date(Date.parse(iso) + 28_800_000).toISOString().slice(11, 16);

export function createInitialQueueState(snapshot, session) {
  const identity = snapshot?.manifest?.identity;
  const clinic = snapshot?.sections?.clinic?.[0];
  if (session?.role !== "DOCTOR_SECRETARY" || !session.actionKinds?.includes("queue.history")
      || !uuid.test(session.claimId ?? "") || !uuid.test(session.identity?.deviceId ?? "")
      || identity?.role !== session.role || identity.deviceId !== session.identity.deviceId
      || identity.ownerUserId !== session.identity.ownerUserId
      || identity.grantId !== session.grantId || identity.doctorId !== session.doctorId
      || identity.queueSessionId !== session.queueSessionId || identity.clinicDate !== session.clinicDate
      || clinic?.queueSession?.id !== session.queueSessionId || clinic.queueSession.status === "CLOSED") {
    fail("This prepared secretary clinic and queue claim do not match the unlocked device.");
  }
  const patients = new Set(snapshot.sections.patients.map((row) => row.id));
  const scope = new Set(session.scope?.patientIds ?? []);
  const visits = new Map(snapshot.sections.visits.map((row) => [row.id, row]));
  const turns = snapshot.sections.queue.map((row) => {
    const visit = row.appointmentId ? visits.get(row.appointmentId) : null;
    if (!uuid.test(row.id) || !patients.has(row.patientId) || !scope.has(row.patientId)
        || (row.appointmentId && (!visit || visit.patientId !== row.patientId || visit.doctorId !== session.doctorId))) {
      fail("The prepared queue contains a patient or visit outside its signed scope.");
    }
    return {
      localConsultationId: row.id, patientId: row.patientId, appointmentId: row.appointmentId,
      queueEntryId: row.id, baseAppointmentUpdatedAt: visit?.updatedAt ?? null,
      baseQueueUpdatedAt: row.updatedAt, provisionalLabel: null, officialNumber: row.queueNumber,
      status: row.status, startTime: visit?.startTime ?? "", bookingPath: visit?.bookingPath ?? "SCHEDULE",
      priorityStatus: row.priority?.status ?? null, events: [], revision: 0, historyHash: null,
      lastActionId: null,
    };
  });
  if (turns.filter((turn) => turn.status === "SERVING").length > 1) fail("The prepared clinic has more than one serving turn.");
  return { v: 1, revision: 0, claimId: session.claimId, doctorId: session.doctorId,
    ownerUserId: session.identity.ownerUserId,
    queueSessionId: session.queueSessionId, deviceId: session.identity.deviceId,
    clinicDate: session.clinicDate, snapshotGeneratedAt: snapshot.manifest.generatedAt,
    temporaryCounter: 0, turns };
}

export function orderLocalQueue(state) {
  const highestOfficial = Math.max(0, ...state.turns.map((turn) => turn.officialNumber ?? 0));
  return orderQueueBoard(state.turns.map((turn) => ({
    ...turn, id: turn.localConsultationId,
    queueNumber: turn.officialNumber ?? highestOfficial + Number(turn.provisionalLabel?.split(" ")[1] ?? 0),
    status: turn.status === "FINISHED" ? "COMPLETED" : turn.status,
    priorityRequest: turn.priorityStatus ? { status: turn.priorityStatus } : null,
    appointment: { bookingPath: turn.bookingPath, startTime: turn.startTime },
  }))).map((row) => ({ ...row, status: row.status === "COMPLETED" && state.turns.find((turn) => turn.localConsultationId === row.id)?.status === "FINISHED"
    ? "FINISHED" : row.status }));
}

export function selectLocallyFinishedVisits(state) {
  return state.turns.filter((turn) => turn.status === "FINISHED").map((turn) => ({
    localConsultationId: turn.localConsultationId, patientId: turn.patientId,
    appointmentId: turn.appointmentId, queueEntryId: turn.queueEntryId,
    provisionalLabel: turn.provisionalLabel, finishedAt: turn.events.at(-1)?.occurredAt ?? null,
    historyActionId: turn.lastActionId,
  }));
}

export function planLocalQueueTransition(state, snapshot, session, input, occurredAt) {
  if (state?.v !== 1 || state.claimId !== session.claimId || state.ownerUserId !== session.identity?.ownerUserId
      || state.deviceId !== session.identity?.deviceId
      || state.doctorId !== session.doctorId || state.queueSessionId !== session.queueSessionId
      || state.clinicDate !== session.clinicDate || state.snapshotGeneratedAt !== snapshot.manifest.generatedAt
      || !Number.isFinite(Date.parse(occurredAt)) || new Date(occurredAt).toISOString() !== occurredAt
      || Date.parse(occurredAt) < Date.parse(snapshot.manifest.generatedAt)) fail("The local queue state or event time is invalid.");
  if (state.turns.filter((turn) => turn.status === "SERVING").length > 1) fail("The local queue has more than one serving turn.");
  const expectedInput = input?.type === "REGISTER" ? "patientId,type" : "localConsultationId,type";
  if (!input || Object.keys(input).sort().join(",") !== expectedInput) fail("Queue actions accept only a prepared patient or a saved turn identity.");
  let turn;
  let nextStatus;
  let temporaryCounter = state.temporaryCounter;
  if (input?.type === "REGISTER") {
    if (!uuid.test(input.patientId ?? "") || !snapshot.sections.patients.some((patient) => patient.id === input.patientId)
        || !session.scope?.patientIds?.includes(input.patientId)
        || state.turns.some((row) => row.patientId === input.patientId && ["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(row.status))) {
      fail("Choose an existing patient in this signed prepared clinic who is not already in line.");
    }
    temporaryCounter += 1;
    turn = { localConsultationId: crypto.randomUUID(), patientId: input.patientId,
      appointmentId: null, queueEntryId: null, baseAppointmentUpdatedAt: null, baseQueueUpdatedAt: null,
      provisionalLabel: `Temporary ${temporaryCounter}`, officialNumber: null,
      status: "WAITING", startTime: clinicTime(occurredAt), bookingPath: "SCHEDULE", priorityStatus: null,
      events: [], revision: 0, historyHash: null, lastActionId: null };
    nextStatus = "WAITING";
  } else {
    turn = state.turns.find((row) => row.localConsultationId === input?.localConsultationId);
    if (!turn || !Object.hasOwn(eventType, input.type)) fail("Choose a saved queue turn and a supported action.");
    nextStatus = transitions[turn.status]?.[input.type];
    if (!nextStatus) {
      if (turn.status === { CALL: "CALLED", SERVE: "SERVING", SKIP: "SKIPPED", FINISH: "FINISHED" }[input.type]) {
        return { unchanged: true, nextState: state, payload: null };
      }
      fail("This local queue action is not allowed from the current turn.");
    }
    if (input.type === "SERVE" && state.turns.some((row) => row.localConsultationId !== turn.localConsultationId && row.status === "SERVING")) {
      fail("Finish the current local serving turn before serving another patient.");
    }
  }
  if (turn.events.length >= 128 || turn.revision >= 100000
      || (turn.events.length && occurredAt < turn.events.at(-1).occurredAt)) fail("This local turn cannot accept another ordered event.");
  const event = { sequence: turn.events.length + 1, type: input.type === "REGISTER" ? "REGISTERED" : eventType[input.type], occurredAt };
  const events = [...turn.events, event];
  const payload = { localConsultationId: turn.localConsultationId, revision: turn.revision + 1,
    baseRevision: turn.revision, baseHistoryHash: turn.historyHash, claimId: state.claimId,
    doctorId: state.doctorId, clinicDate: state.clinicDate, patientId: turn.patientId,
    appointmentId: turn.appointmentId, queueEntryId: turn.queueEntryId,
    baseAppointmentUpdatedAt: turn.baseAppointmentUpdatedAt, baseQueueUpdatedAt: turn.baseQueueUpdatedAt,
    provisionalLabel: turn.provisionalLabel, events };
  const updated = { ...turn, status: nextStatus, events, revision: turn.revision + 1 };
  return { unchanged: false, payload, nextState: { ...state, revision: state.revision + 1,
    temporaryCounter, turns: input.type === "REGISTER" ? [...state.turns, updated]
      : state.turns.map((row) => row.localConsultationId === turn.localConsultationId ? updated : row) } };
}

export async function commitLocalQueueAction(session, snapshot, writer, input, { now = () => new Date() } = {}) {
  const current = await session.readQueueState() ?? createInitialQueueState(snapshot, session);
  const occurredAt = await session.checkAccess() ?? now().toISOString();
  const planned = planLocalQueueTransition(current, snapshot, session, input, occurredAt);
  if (planned.unchanged) return { saved: false, unchanged: true, state: current };
  const action = { actionId: crypto.randomUUID(), deviceId: session.identity.deviceId, grantId: session.grantId,
    kind: "queue.history", formatVersion: 1, capturedAt: occurredAt, payload: planned.payload };
  const payloadHash = await offlinePayloadDigest(planned.payload);
  const nextState = { ...planned.nextState, turns: planned.nextState.turns.map((turn) =>
    turn.localConsultationId === planned.payload.localConsultationId
      ? { ...turn, historyHash: payloadHash, lastActionId: action.actionId } : turn) };
  await session.commitQueueCapture(action, nextState, current.revision, writer, { contentDigest: await offlineActionDigest(action) });
  return { saved: true, unchanged: false, actionId: action.actionId, state: nextState };
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";
import { validateOfflineHistoryChain } from "../../src/services/offlineHistoryValidation.js";

function chain(types = ["REGISTERED", "CALLED", "SERVING", "FINISHED"]) {
  const localConsultationId = randomUUID();
  const claimId = randomUUID();
  const doctorId = randomUUID();
  const patientId = randomUUID();
  const grantId = randomUUID();
  const ownerUserId = randomUUID();
  const deviceId = randomUUID();
  const events = types.map((type, index) => ({ sequence: index + 1, type,
    occurredAt: `2026-10-19T01:0${index}:00.000Z` }));
  const rows = [];
  for (let revision = 1; revision <= events.length; revision += 1) {
    const payload = { localConsultationId, revision, baseRevision: revision - 1,
      baseHistoryHash: rows.at(-1)?.receipt.payloadHash ?? null, claimId, doctorId,
      clinicDate: "2026-10-19", patientId, appointmentId: null, queueEntryId: null,
      baseAppointmentUpdatedAt: null, baseQueueUpdatedAt: null, provisionalLabel: "Temporary 1",
      events: events.slice(0, revision) };
    rows.push({ ...payload, clinicDate: new Date("2026-10-19T00:00:00.000Z"),
      receipt: { payloadHash: hashOfflinePayload(payload), grantId, ownerUserId, deviceId,
        capturedAt: new Date(events[revision - 1].occurredAt) } });
  }
  return rows;
}

test("only a complete ordered local history can be finalized", () => {
  const rows = chain();
  assert.deepEqual(validateOfflineHistoryChain(rows, rows.at(-1), "NEW"), { state: "READY", status: "FINISHED" });
  assert.equal(validateOfflineHistoryChain(rows.slice(1), rows.at(-1), "NEW").state, "WAITING_DEPENDENCY");
  assert.equal(validateOfflineHistoryChain([...rows, rows[2]], rows.at(-1), "NEW").state, "NEEDS_REVIEW");
});

test("changed prefix, wrong actor and impossible queue order require review", () => {
  const rows = chain();
  const changed = structuredClone(rows);
  changed[2].baseHistoryHash = "0".repeat(64);
  assert.equal(validateOfflineHistoryChain(changed, changed.at(-1), "NEW").reasonCode, "OFFLINE_HISTORY_PREFIX_CONFLICT");
  const differentActor = structuredClone(rows);
  differentActor[1].receipt.ownerUserId = randomUUID();
  assert.equal(validateOfflineHistoryChain(differentActor, differentActor.at(-1), "NEW").reasonCode, "OFFLINE_HISTORY_IDENTITY_CONFLICT");
  const skippedCall = chain(["REGISTERED", "SERVING"]);
  assert.equal(validateOfflineHistoryChain(skippedCall, skippedCall.at(-1), "NEW").reasonCode, "OFFLINE_HISTORY_EVENT_CONFLICT");
});

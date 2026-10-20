import assert from "node:assert/strict";
import test from "node:test";
import { automaticPreparationSelection, mustStartFreshOfflinePreparation, offlinePreparationFailureStatus, selectedSecretaryPatientIds } from "../../client/src/offline/automaticPreparationSelection.js";

const now = new Date("2026-10-20T05:00:00.000Z"); // 13:00 in Manila.

test("secretary preparation opens an empty clinic queue for the selected real window", async () => {
  const requested = [];
  const selection = await automaticPreparationSelection({
    role: "DOCTOR_SECRETARY", queueSessionId: null,
    windows: [{ id: "morning", startTime: "09:00", endTime: "12:00" },
      { id: "afternoon", startTime: "13:00", endTime: "17:00" }],
  }, async (clinicWindowId) => {
    requested.push(clinicWindowId);
    return { queueSessionId: "real-queue" };
  }, now);
  assert.deepEqual(requested, ["afternoon"]);
  assert.deepEqual(selection, { clinicWindowId: "afternoon", queueSessionId: "real-queue", patientIds: [] });
});

test("secretary preparation reuses an existing clinic queue", async () => {
  const selection = await automaticPreparationSelection({ role: "DOCTOR_SECRETARY", queueSessionId: "existing",
    windows: [{ id: "afternoon", startTime: "13:00", endTime: "17:00" }] },
  () => { throw new Error("Existing queue must not be reopened"); }, now);
  assert.equal(selection.queueSessionId, "existing");
});

test("an unavailable clinic window never opens a queue", async () => {
  await assert.rejects(automaticPreparationSelection({ role: "DOCTOR_SECRETARY", queueSessionId: null, windows: [] },
    () => { throw new Error("Must not open a queue without a window"); }, now), /No clinic window is available today/);
});

test("secretary patient selection requires distinct existing record IDs within the snapshot limit", () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(selectedSecretaryPatientIds([second, first]), [first, second]);
  assert.throws(() => selectedSecretaryPatientIds([]), /Select 1–100 distinct/);
  assert.throws(() => selectedSecretaryPatientIds([first, first]), /Select 1–100 distinct/);
  assert.throws(() => selectedSecretaryPatientIds(["not-a-patient-id"]), /Select 1–100 distinct/);
  assert.throws(() => selectedSecretaryPatientIds(Array.from({ length: 101 }, (_, index) =>
    `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`)), /Select 1–100 distinct/);
});

test("an oversized patient directory sends the secretary to bounded online selection", () => {
  const error = { response: { status: 413, data: { message: "The patient directory exceeds the offline limit.",
    details: { code: "OFFLINE_PATIENT_DIRECTORY_TOO_LARGE" } } } };
  assert.equal(offlinePreparationFailureStatus(error, "DOCTOR_SECRETARY"), "selection-required");
  assert.equal(offlinePreparationFailureStatus(error, "DOCTOR"), "unavailable");
  assert.equal(offlinePreparationFailureStatus({ response: { data: {
    details: { code: "OFFLINE_PATIENT_SCOPE_REQUIRED" } } } }, "DOCTOR_SECRETARY"), "unavailable");
  assert.equal(offlinePreparationFailureStatus({ response: { status: 409,
    data: { details: { code: "OFFLINE_QUEUE_ALREADY_CLAIMED" } } } }, "DOCTOR_SECRETARY"), "unavailable");
});

test("a stale server snapshot needs a fresh preparation intent", () => {
  const failure = (code) => ({ response: { status: 409, data: { details: { code } } } });
  assert.equal(mustStartFreshOfflinePreparation(failure("OFFLINE_SNAPSHOT_STALE")), true);
  assert.equal(mustStartFreshOfflinePreparation(failure("OFFLINE_PREPARATION_CHANGED")), true);
  assert.equal(mustStartFreshOfflinePreparation(failure("OFFLINE_CLINIC_WINDOW_CHANGED")), true);
  assert.equal(mustStartFreshOfflinePreparation(failure("OFFLINE_QUEUE_ALREADY_CLAIMED")), false);
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { canCacheRequest, commandEntity, commandKind } from "../client/src/services/pwaOffline/policy.js";
import { hospitalClock, ingestResponse, localRead, projectCommand, reconcilePwaReceipt } from "../client/src/services/pwaOffline/projections.js";

const path = "/doctor/managed-concerns";
const at = "2026-11-13T02:00:00.000Z";
const concern = { id: "existing", label: "Headache", updatedAt: at };
const secretary = { role: "DOCTOR_SECRETARY" };

test("staff concern reads are cached only for staff and never authorize concern editing", () => {
  const config = { method: "get", url: "/staff/doctors/doctor/concerns" };
  assert.equal(canCacheRequest(config, { role: "OPD_STAFF" }), true);
  for (const role of ["PATIENT", "DOCTOR", "DOCTOR_SECRETARY"]) assert.equal(canCacheRequest(config, { role }), false);
  assert.equal(commandKind({ method: "post", url: path, data: { label: "Not permitted" } }, { role: "OPD_STAFF" }), null);
});

test("offline walk-ins validate the doctor's saved concern revisions and preserve text snapshots for both roles", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2030-01-07T01:15:00.000Z") });
  const day = hospitalClock().date;
  const choices = [concern, { id: "second", label: "Cough", updatedAt: at }];
  const selections = choices.map(({ id, updatedAt }) => ({ id, updatedAt }));
  const fresh = role => {
    const account = { user: { role }, grant: { doctorId: role === "DOCTOR_SECRETARY" ? "doctor" : null },
      outbox: [], mappings: {}, responses: [{ url: "/staff/doctors/doctor/concerns", params: {}, data: { concerns: choices } }],
      doctors: [{ id: "doctor", name: "Fixture Doctor", isAcceptingAppointments: true,
        schedules: [{ isActive: true, dayOfWeek: "MONDAY", startTime: "00:00", endTime: "23:59", bookingMethod: "SCHEDULE" }], scheduleExceptions: [] }] };
    ingestResponse(account, { url: path }, { concerns: choices });
    ingestResponse(account, { url: "/staff/patients" }, { patients: [{ id: "patient", name: "Fixture Patient" }] });
    return account;
  };
  for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY"]) {
    const url = role === "OPD_STAFF" ? "/staff/walk-ins" : "/doctor/walk-ins";
    const body = { doctorId: role === "OPD_STAFF" ? "doctor" : "forged-doctor", existingPatientId: "patient", appointmentDate: day,
      bookingPath: "SCHEDULE", concernSelections: selections, otherConcern: "Dizziness", reasonForVisit: "Untrusted preview" };
    const apply = (account, changes = {}) => projectCommand(account, { url, data: { ...body, ...changes } }, "walkIn",
      { id: randomUUID(), createdAt: new Date().toISOString(), localIds: {} });
    const account = fresh(role);
    apply(account);
    const visit = Object.values(account.entities.appointments)[0];
    assert.equal(visit.doctor.id, "doctor");
    assert.equal(visit.reasonForVisit, "Cough; Headache; Other concern: Dizziness");
    ingestResponse(account, { url: path }, { concerns: [{ ...concern, label: "Updated wording", updatedAt: "2030-01-07T01:16:00.000Z" }] });
    assert.equal(visit.reasonForVisit, "Cough; Headache; Other concern: Dizziness");
    for (const invalid of [
      { concernSelections: [{ ...selections[0], id: "other-doctor-choice" }] },
      { concernSelections: [{ ...selections[0], updatedAt: "2030-01-07T01:16:00.000Z" }] },
      { concernSelections: [selections[0], selections[0]] }, { otherConcern: " " }, { otherConcern: "x".repeat(500) },
    ]) {
      const untouched = fresh(role);
      const before = JSON.stringify(untouched.entities);
      assert.throws(() => apply(untouched, invalid));
      assert.equal(JSON.stringify(untouched.entities), before, "Invalid concerns cannot create local patients, visits, or queues");
    }
    const otherOnly = fresh(role);
    otherOnly.responses = [];
    apply(otherOnly, { concernSelections: [], otherConcern: "Another concern" });
    assert.equal(Object.values(otherOnly.entities.appointments)[0].reasonForVisit, "Other concern: Another concern");
  }
});
function saved() {
  const account = { user: secretary, grant: { doctorId: "doctor" }, outbox: [], responses: [], mappings: {} };
  ingestResponse(account, { url: path }, { concerns: [concern] });
  return account;
}
function apply(account, kind, url, data = {}) {
  const action = { id: `action-${account.outbox.length}`, url, state: "PENDING", localIds: {}, createdAt: at };
  const result = projectCommand(account, { url, data }, kind, action);
  account.outbox.push({ ...action, changed: result.changed });
  return { action, result };
}
const rows = account => localRead(account, { url: path }).concerns;

test("concern offline access and commands belong to the secretary role", () => {
  for (const [method, url, kind] of [
    ["post", path, "concernCreate"],
    ["put", `${path}/existing`, "concernUpdate"],
    ["delete", `${path}/existing`, "concernRemove"],
  ]) {
    assert.equal(commandKind({ method, url }, secretary), kind);
    for (const role of ["DOCTOR", "OPD_STAFF", "PATIENT", "ADMIN"]) {
      assert.equal(commandKind({ method, url }, { role }), null);
      assert.equal(canCacheRequest({ method: "get", url: path }, { role }), false);
    }
  }
  assert.equal(canCacheRequest({ method: "get", url: path }, secretary), true);
  assert.deepEqual(commandEntity({ url: `${path}/existing` }, "concernUpdate"), { kind: "concern", id: "existing" });
});

test("offline catalog supports add, edit, removal and normalized duplicate validation", () => {
  const account = saved();
  const created = apply(account, "concernCreate", path, { label: "  General   consultation " });
  assert.equal(created.result.data.concern.label, "General consultation");
  assert.equal(created.action.localIds.concernId, created.result.data.concern.id);
  assert.deepEqual(rows(account).map(row => row.label), ["General consultation", "Headache"]);
  const id = created.result.data.concern.id;
  apply(account, "concernUpdate", `${path}/${id}`, { label: "Follow-up" });
  assert.deepEqual(rows(account).map(row => row.label), ["Follow-up", "Headache"]);
  const before = JSON.stringify(account.entities);
  for (const label of [" HEADACHE ", "  Other   concern ", "", " ".repeat(4), "x".repeat(101), undefined]) {
    assert.throws(() => apply(account, "concernCreate", path, { label }));
    assert.equal(JSON.stringify(account.entities), before);
  }
  apply(account, "concernRemove", `${path}/${id}`);
  assert.deepEqual(rows(account).map(row => row.id), [concern.id]);
  assert.throws(() => apply(account, "concernUpdate", `${path}/${id}`, { label: "Returned" }));
  apply(account, "concernCreate", path, { label: "Follow-up" });
  assert.equal(rows(account).length, 2);
});

test("a fresh canonical catalog replaces removed rows and older snapshots gain concern storage", () => {
  const account = { user: secretary, grant: { doctorId: "doctor" }, entities: { appointments: {}, patients: {} } };
  ingestResponse(account, { url: path }, { concerns: [concern] });
  assert.equal(rows(account).length, 1);
  ingestResponse(account, { url: path }, { concerns: [] });
  assert.deepEqual(rows(account), []);
});

test("replay acknowledgement preserves a later local edit or removal", () => {
  const account = saved();
  const first = apply(account, "concernUpdate", `${path}/existing`, { label: "First wording" }).action;
  apply(account, "concernUpdate", `${path}/existing`, { label: "Second wording" });
  reconcilePwaReceipt(account, first, { response: { data: { concern: { ...concern, label: "First wording" } } } });
  assert.equal(rows(account)[0].label, "Second wording");
  apply(account, "concernRemove", `${path}/existing`);
  reconcilePwaReceipt(account, first, { response: { data: { concern } } });
  assert.deepEqual(rows(account), []);
});

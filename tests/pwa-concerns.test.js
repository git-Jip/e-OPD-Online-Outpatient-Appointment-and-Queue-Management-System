import assert from "node:assert/strict";
import { test } from "node:test";
import { canCacheRequest, commandEntity, commandKind } from "../client/src/services/pwaOffline/policy.js";
import { ingestResponse, localRead, projectCommand, reconcilePwaReceipt } from "../client/src/services/pwaOffline/projections.js";

const path = "/doctor/managed-concerns";
const at = "2026-11-13T02:00:00.000Z";
const concern = { id: "existing", label: "Headache", updatedAt: at };
const secretary = { role: "DOCTOR_SECRETARY" };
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

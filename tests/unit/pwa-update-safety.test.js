import assert from "node:assert/strict";
import { test } from "node:test";
import { beginPwaWrite, finishPwaWrite, hasPendingPwaWrites, setPwaConnectionAvailable } from "../../client/src/services/pwaActivity.js";
import { applyPwaUpdate, getPwaUpdateBlocker } from "../../client/src/services/pwaUpdateSafety.js";

const closedPage = { querySelector: () => null, querySelectorAll: () => [] };

test("updates wait for writes to settle while routine reads do not block them", () => {
  const read = { method: "get" };
  const first = { method: "post" };
  const second = { method: "patch" };
  beginPwaWrite(read);
  assert.equal(hasPendingPwaWrites(), false);
  beginPwaWrite(first); beginPwaWrite(second);
  assert.match(getPwaUpdateBlocker(closedPage, "/faq"), /current action/);
  finishPwaWrite(first);
  assert.equal(hasPendingPwaWrites(), true);
  finishPwaWrite(second); finishPwaWrite(second);
  assert.equal(getPwaUpdateBlocker(closedPage, "/faq"), "");
});

test("connection recovery never queues or replays a rejected write", () => {
  const request = { method: "post" };
  setPwaConnectionAvailable(false);
  assert.throws(() => beginPwaWrite(request), { code: "EOPD_CONNECTION_REQUIRED" });
  setPwaConnectionAvailable(true);
  assert.equal(hasPendingPwaWrites(), false);
  assert.equal(request.pwaWriteToken, undefined);
});

test("account completion and payment return steps cannot be reloaded by update", () => {
  for (const path of ["/auth/complete", "/patient/setup-password", "/personnel/setup-password", "/reset-password", "/payment-return"]) {
    assert.match(getPwaUpdateBlocker(closedPage, path), /Finish this account or payment step/);
  }
});

test("update rechecks work that starts while the next worker is activating", async () => {
  const serviceWorker = new EventTarget();
  let blocker = "";
  let reloads = 0;
  const registration = { waiting: { postMessage(message) {
    assert.deepEqual(message, { type: "SKIP_WAITING" });
    blocker = "A payment is still saving.";
    serviceWorker.dispatchEvent(new Event("controllerchange"));
  } } };
  await assert.rejects(applyPwaUpdate(registration, {
    serviceWorker, canReload: () => blocker, reload: () => reloads++,
  }), /payment is still saving/);
  assert.equal(reloads, 0);
});

test("a blocked update never activates the waiting worker", async () => {
  let activated = false;
  await assert.rejects(applyPwaUpdate({ waiting: { postMessage() { activated = true; } } }, {
    serviceWorker: new EventTarget(), canReload: () => "Finish your form first.", reload() { assert.fail("Unexpected reload"); },
  }), /Finish your form first/);
  assert.equal(activated, false);
});

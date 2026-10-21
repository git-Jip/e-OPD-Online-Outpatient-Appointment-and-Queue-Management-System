import test from "node:test";
import assert from "node:assert/strict";
import { createReachability } from "../../src/lan/connection/reachability.js";
import { createCloudExchange } from "../../src/lan/connection/exchange.js";

test("only three spaced transport failures after authenticated readiness qualify; hints and auth/TLS failures cannot", () => {
  let at = 0; const detector = createReachability({ monotonic: () => at });
  assert.equal(detector.observe("TRANSPORT"), "PAUSED");
  assert.equal(detector.observe("AUTHENTICATED"), "ONLINE");
  for (let i = 0; i < 2; i++) { at += 2000; assert.equal(detector.observe("TRANSPORT"), "RETRY"); }
  assert.equal(detector.observe("TRANSPORT"), "RETRY");
  at += 2000; assert.equal(detector.observe("TRANSPORT"), "OUTAGE");
  assert.equal(detector.observe("REJECTED"), "PAUSED");
  at += 2000; assert.equal(detector.observe("TRANSPORT"), "PAUSED");
  detector.observe("AUTHENTICATED"); at += 16000;
  assert.equal(detector.observe("TRANSPORT"), "PAUSED");
  detector.observe("AUTHENTICATED"); at -= 1;
  assert.equal(detector.observe("TRANSPORT"), "PAUSED");
  at = NaN; assert.equal(detector.observe("AUTHENTICATED"), "PAUSED");
});

test("fixed-origin probes reject redirects/HTML/auth and TLS; transport failure is distinguished", async () => {
  const origin = "https://cloud.eopd.test";
  for (const response of [new Response("<html>portal</html>", { headers: { "content-type": "text/html" } }), new Response("{}", { status: 401 }), new Response("bad", { headers: { "content-type": "application/json" } })]) {
    await assert.rejects(createCloudExchange(origin, async (url, init) => {
      assert.equal(url, `${origin}/api/clinic-outage/v1/control/read`); assert.equal(init.redirect, "error"); return response;
    })("control/read", {}), error => error.code !== "CLOUD_TRANSPORT_UNAVAILABLE");
  }
  for (const code of ["CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID"]) {
    await assert.rejects(createCloudExchange(origin, async () => { throw new Error("fetch failed", { cause: { code } }); })("control/read", {}), error => error.code !== "CLOUD_TRANSPORT_UNAVAILABLE");
  }
  await assert.rejects(createCloudExchange(origin, async () => { throw new Error("fetch failed", { cause: { code: "ENETUNREACH" } }); })("control/read", {}), { code: "CLOUD_TRANSPORT_UNAVAILABLE" });
});

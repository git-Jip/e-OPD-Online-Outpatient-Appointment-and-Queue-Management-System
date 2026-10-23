import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { retiredOfflineRouter } from "../../src/routes/retiredOfflineRoutes.js";

test("old clients cannot prepare, capture, recover or replay work after retirement", async () => {
  const app = express();
  let reachedLiveMiddleware = false;
  for (const prefix of ["/api/offline", "/api/lan", "/api/lan-sync", "/api/clinic-outage"]) {
    app.use(prefix, retiredOfflineRouter);
  }
  app.use(() => { reachedLiveMiddleware = true; });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const prefix of ["/api/offline", "/api/lan", "/api/lan-sync", "/api/clinic-outage"]) {
    const base = `${origin}${prefix}`;
    for (const [method, path] of [
      ["GET", "/policy"], ["GET", "/keys"], ["POST", "/devices/enroll"],
      ["POST", "/preparations"], ["POST", "/preparations/old/activate"],
      ["POST", "/actions"], ["GET", "/actions/old"], ["POST", "/queue-resume"],
      ["POST", "/review/old/resolutions"], ["POST", "/histories/old/diagnosis"],
      ["POST", "/vaults/old/recover"], ["DELETE", "/devices/old"],
    ]) {
      const response = await fetch(`${base}${path}`, {
        method, headers: { "Content-Type": "application/json", Authorization: "Bearer old-client-token" },
        // The retirement boundary must not parse a stale or malformed capture.
        ...(method === "POST" ? { body: "invalid-old-capture" } : {}),
      });
      assert.equal(response.status, 410, `${method} ${path}`);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual((await response.json()).details, {
        code: "OFFLINE_MODE_RETIRED", retainedWorkPreserved: true,
      });
    }
    }
    assert.equal(reachedLiveMiddleware, false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { randomUUID } from "node:crypto";
import { createCloudGateway, cloudHealth } from "../../src/lan/cloudGateway.js";

test("fixed cloud gateway retains ordinary bearer checks, strips appliance cookies and denies other domains and local-owner writes", async () => {
  const sent = []; let owned = false;
  const app = express(), origin = "https://clinic.test";
  app.use("/api/cloud", createCloudGateway({ origin, cloudOrigin: "https://cloud.test",
    database: { prisma: { localScope: { count: async () => Number(owned) } } },
    request: async (url, options) => {
      sent.push({ url: String(url), options });
      return new Response(JSON.stringify({ message: "Cloud authorization is still required." }), { status: 401, headers: { "Content-Type": "application/json" } });
    } }));
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/cloud`;
  try {
    const response = await fetch(`${base}/doctor/appointments?date=2026-10-21`, {
      headers: { Cookie: "__Host-eopd_lan=must-not-forward", Authorization: "Bearer synthetic-cloud-session" },
    });
    assert.equal(response.status, 401);
    assert.equal(sent[0].url, "https://cloud.test/api/doctor/appointments?date=2026-10-21");
    assert.deepEqual(sent[0].options.headers, { Accept: "application/json", Origin: origin, Authorization: "Bearer synthetic-cloud-session" });
    assert.equal(sent[0].options.redirect, "error");
    for (const path of ["/admin/backups", "/patient/appointments", "/offline/actions", "/https://evil.test", "/doctor/%2Fadmin", "/auth/login"]) {
      assert.equal((await fetch(`${base}${path}`)).status, 404);
    }
    assert.equal((await fetch(`${base}/doctor/queue`, { method: "POST", headers: { Origin: "https://evil.test", "Content-Type": "application/json" }, body: "{}" })).status, 403);
    owned = true;
    assert.equal((await fetch(`${base}/doctor/queue`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}" })).status, 409);
    assert.equal(sent.length, 1);
    assert.equal(response.headers.get("set-cookie"), null);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test("cloud reachability requires the exact API health response; HTML or errors never allow online entry", async () => {
  const health = body => cloudHealth("https://cloud.test", async (url, options) => {
    assert.equal(url, "https://cloud.test/api/health"); assert.equal(options.redirect, "error");
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  });
  assert.equal(await health({ status: "ok", service: "e-OPD API" }), true);
  assert.equal(await health({ status: "ok", service: "captive portal" }), false);
  assert.equal(await health({ status: "ok", service: "e-OPD API", padding: "x".repeat(4096) }), false);
  assert.equal(await cloudHealth("https://cloud.test", async () => new Response("<html>Sign in</html>")), false);
  assert.equal(await cloudHealth("https://cloud.test", async () => { throw new Error("Synthetic TLS failure"); }), false);
});

test("online document uploads and downloads remain bounded pass-through requests under ordinary cloud authorization", async () => {
  const id = randomUUID(), origin = "https://clinic.test", sent = [];
  const app = express();
  app.use("/api/cloud", createCloudGateway({ origin, cloudOrigin: "https://cloud.test", database: { prisma: { localScope: { count: async () => 0 } } },
    request: async (url, options) => {
      sent.push({ url: String(url), options });
      return options.method === "GET" ? new Response("synthetic PDF bytes", { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="synthetic.pdf"' } })
        : new Response('{"uploaded":true}', { headers: { "Content-Type": "application/json" } });
    } }));
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/cloud`;
  try {
    const headers = { Origin: origin, Authorization: "Bearer synthetic", "Content-Type": "multipart/form-data; boundary=synthetic-boundary" };
    const body = "--synthetic-boundary\r\nSynthetic multipart content\r\n--synthetic-boundary--";
    assert.equal((await fetch(`${base}/doctor/medical-requests/${id}/document`, { method: "POST", headers, body })).status, 200);
    assert.equal(sent[0].options.headers["Content-Type"], headers["Content-Type"]);
    assert.equal(Buffer.from(sent[0].options.body).toString(), body);
    const file = await fetch(`${base}/doctor/medical-requests/${id}/document`, { headers: { Authorization: "Bearer synthetic" } });
    assert.equal(await file.text(), "synthetic PDF bytes");
    assert.equal(file.headers.get("content-type"), "application/pdf");
    assert.equal(file.headers.get("content-disposition"), 'attachment; filename="synthetic.pdf"');
    assert.equal((await fetch(`${base}/doctor/appointments`, { method: "POST", headers, body })).status, 403);
    assert.equal(sent.length, 2);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

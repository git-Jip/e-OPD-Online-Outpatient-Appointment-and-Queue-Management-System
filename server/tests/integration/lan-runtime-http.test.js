import test from "node:test";
import assert from "node:assert/strict";
import { Agent, request } from "node:https";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { startLanRuntime } from "../../src/lan/server.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";

const cert = process.env.EOPD_DESIGN_TEST_CERT;
const lookup = (_hostname, options, done) => options.all
  ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4);
function fetchLocal(port, agent, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "clinic.test", port, path, agent, lookup, timeout: 3000, ...options }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("LAN test timed out")));
    req.end(options.method === "POST" ? "{malformed synthetic capture" : undefined);
  });
}

test("disabled entry boots without cloud credentials, TLS files or generated local client access", async () => {
  assert.equal((await startLanRuntime({ env: {} })).enabled, false);
});

test("two strict TLS clients reach shell/health; all clinical and cloud actions are refused without external services", async () => {
  const db = await createLocalTestDatabase(), agents = [new Agent({ ca: cert }), new Agent({ ca: cert }), new Agent()];
  let child;
  try {
    await localFixture(db.client);
    const listener = createServer();
    await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    const systemEnv = Object.fromEntries(["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"].filter(key => process.env[key]).map(key => [key, process.env[key]]));
    child = spawn(process.execPath, ["--import", "tsx", "tests/integration/support/lan-runtime-child.js"], {
      cwd: fileURLToPath(new URL("../../", import.meta.url)), stdio: ["pipe", "pipe", "pipe"],
      env: { ...systemEnv, LAN_RUNTIME: "foundation", LAN_ORIGIN: `https://clinic.test:${port}`, LAN_DATABASE_URL: db.url,
        LAN_TLS_CERT_PATH: "unused-in-memory-test", LAN_TLS_KEY_PATH: "unused-in-memory-test",
        EOPD_DESIGN_TEST_CERT: cert, EOPD_DESIGN_TEST_KEY: process.env.EOPD_DESIGN_TEST_KEY },
    });
    let errors = "";
    child.stderr.on("data", chunk => { errors += chunk; });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`LAN smoke startup timed out: ${errors}`)), 15000);
      child.stdout.on("data", chunk => { if (chunk.toString().includes("LAN_SMOKE_READY")) { clearTimeout(timer); resolve(); } });
      child.once("exit", code => { clearTimeout(timer); reject(new Error(`LAN smoke exited ${code}: ${errors}`)); });
    });
    const index = await readFile(new URL("../../../client/dist/index.html", import.meta.url), "utf8");
    const paths = [...index.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(match => match[1]);
    assert.ok(paths.length > 0);
    for (const agent of agents.slice(0, 2)) {
      assert.equal((await fetchLocal(port, agent, "/")).body, index.replace("<head>", '<head><meta name="eopd-runtime" content="lan">'));
      assert.equal((await fetchLocal(port, agent, "/api/lan/v1/health")).status, 200);
      const ready = await fetchLocal(port, agent, "/api/lan/v1/ready");
      assert.equal(ready.headers["cache-control"], "no-store");
      assert.deepEqual(JSON.parse(ready.body), { serviceReady: true, writeReady: false, reason: "LOCAL_PREPARATION_REQUIRED" });
      for (const path of paths) assert.equal((await fetchLocal(port, agent, path)).status, 200);
    }
    for (const path of ["/patients", "/queue", "/diagnoses", "/registrations", "/bills", "/cash", "/prepare", "/sync", "/authority"]) {
      for (const method of ["GET", "POST", "DELETE"]) {
        const response = await fetchLocal(port, agents[0], `/api/lan/v1${path}`, { method, headers: { Authorization: "Bearer forged", "Content-Type": "application/json" } });
        assert.equal(response.status, 503, `${method} ${path}`);
        assert.equal(JSON.parse(response.body).code, "LOCAL_WORK_NOT_ENABLED");
      }
    }
    for (const path of ["/api/auth/login", "/api/staff/patients", "/api/doctor/patients", "/api/admin/backups", "/api/paymongo/webhook",
      "/api/patient/appointments", "/api/payments", "/socket.io/", "/API/lan/v1/patients"]) {
      assert.equal((await fetchLocal(port, agents[0], path, { method: "POST" })).status, 404, path);
    }
    assert.equal((await fetchLocal(port, agents[0], "/api/offline/actions", { method: "POST" })).status, 410);
    assert.equal((await fetchLocal(port, agents[0], "/.env")).status, 404);
    assert.equal((await fetchLocal(port, agents[0], "/", { servername: "clinic.test", headers: { Host: "wrong.test" } })).status, 403);
    assert.equal((await fetchLocal(port, agents[0], "/", { headers: { Origin: "https://evil.test" } })).status, 403);
    await assert.rejects(fetchLocal(port, agents[2], "/"), error => error.code === "DEPTH_ZERO_SELF_SIGNED_CERT");
    await assert.rejects(fetchLocal(port, agents[0], "/", { hostname: "wrong.test" }), error => error.code === "ERR_TLS_CERT_ALTNAME_INVALID");
    assert.equal(await db.prisma.localOperation.count(), 0);
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.stdin.end("stop\n");
    assert.equal(await exited, 0, errors);
  } finally {
    for (const agent of agents) agent.destroy();
    if (child && child.exitCode === null && child.signalCode === null) { const exited = new Promise(resolve => child.once("exit", resolve)); child.kill(); await exited; }
    await db.close();
  }
});

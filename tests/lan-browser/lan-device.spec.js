import { chromium, expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import { mkdtemp, readFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, basename } from "node:path";
import { canonical } from "../../shared/lanProtocol.js";

const digest = value => createHash("sha256").update(typeof value === "string" ? value : canonical(value)).digest("hex");
const moduleUrl = "/client/src/lan/device.js";
const boundPages = new WeakSet();
const fixture = { userId: randomUUID(), doctorId: randomUUID(), patientId: randomUUID(), serverId: randomUUID(),
  code: "one-use-synthetic-code", csrf: "synthetic-csrf", sessionId: randomUUID() };

async function mockLan() {
  let challenge, publicKey, nonce, invalidNonce = false;
  const requests = [], verified = [];
  function verifyProof(value, signature) {
    expect(verify("sha256", Buffer.from(canonical(value)), { key: createPublicKey({ key: publicKey, format: "jwk" }),
      dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
  }
  const server = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && [moduleUrl, "/shared/lanProtocol.js"].includes(req.url)) {
        res.setHeader("Content-Type", "text/javascript");
        return res.end(await readFile(new URL(`../../${req.url.slice(1)}`, import.meta.url)));
      }
      if (req.method === "GET" && req.url === "/") {
        res.setHeader("Content-Type", "text/html"); return res.end("<!doctype html><title>LAN device test</title>");
      }
      if (req.method !== "POST") { res.statusCode = 404; return res.end(); }
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push({ path: req.url, body, authorization: req.headers.authorization });
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/lan/v1/access/challenge") {
        expect(body.doctorId).toBe(fixture.doctorId); publicKey = body.publicKey;
        challenge = { payload: { id: randomUUID(), serverId: fixture.serverId, deviceId: body.deviceId,
          doctorId: body.doctorId, nonce: randomUUID(), protocolVersion: 1 }, signature: "synthetic-appliance-envelope" };
        return res.end(JSON.stringify(challenge));
      }
      if (req.url === "/api/lan/v1/access/redeem") {
        expect(body.code).toBe(fixture.code); expect(body.challengeId).toBe(challenge.payload.id);
        verifyProof({ kind: "REDEEM_DEVICE", codeHash: digest(body.code), challengeHash: digest(challenge),
          serverId: fixture.serverId }, body.deviceProof);
        verified.push("redeem");
        return res.end(JSON.stringify({ csrf: fixture.csrf, sessionId: fixture.sessionId, userId: fixture.userId, expiresAt: "2026-10-22T00:00:00.000Z" }));
      }
      if (req.url === "/api/lan/v1/access/nonce") {
        expect(req.headers["x-lan-csrf"]).toBe(fixture.csrf);
        nonce = { nonceId: randomUUID(), nonce: randomUUID(), sessionId: fixture.sessionId, ...body };
        return res.end(JSON.stringify(invalidNonce ? { ...nonce, sessionId: randomUUID() } : nonce));
      }
      if (["/api/lan/v1/example", "/api/lan/v1/access/logout"].includes(req.url)) {
        expect(req.headers["x-lan-csrf"]).toBe(fixture.csrf);
        expect(body.proof.nonceId).toBe(nonce.nonceId); expect(body.proof.nonce).toBe(nonce.nonce);
        expect(nonce.path).toBe(req.url); expect(nonce.bodyHash).toBe(digest(body.data ?? null));
        verifyProof({ kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }, body.proof.signature);
        verified.push(req.url); return res.end(JSON.stringify({ saved: true }));
      }
      res.statusCode = 404; res.end("{}");
    } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ error: error.message })); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, requests, verified, invalidateNonce: () => { invalidNonce = true; },
    prepare: async input => {
      expect(input.challenge).toEqual(challenge); expect(input.devicePublicKey).toEqual(publicKey);
      expect(input.selectedPatientIds).toEqual([fixture.patientId]); verifyProof(challenge.payload, input.deviceProof);
      verified.push("cloud-device");
      return { localOrigin: origin, userId: fixture.userId, code: fixture.code, capability: "synthetic-capability-must-not-be-stored" };
    },
    close: () => new Promise(resolve => server.close(resolve)) };
}

async function prepare(page, lan) {
  await loopbackOnly(page, lan.origin);
  if (!boundPages.has(page)) { await page.exposeFunction("syntheticOnlinePrepare", lan.prepare); boundPages.add(page); }
  await page.goto(lan.origin);
  expect(await page.evaluate(() => globalThis.isSecureContext)).toBe(true);
  await page.evaluate(async ({ userId, doctorId, patientId, moduleUrl }) => {
    const { prepareDevice } = await import(moduleUrl);
    await prepareDevice({ accountId: userId, doctorId, selectedPatientIds: [patientId], onlinePrepare: globalThis.syntheticOnlinePrepare });
  }, { ...fixture, moduleUrl });
}

async function loopbackOnly(page, origin) {
  await page.route("**/*", route => route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort());
}

async function removeProfile(profile) {
  const resolved = await realpath(profile), root = await realpath(tmpdir());
  if (dirname(resolved) !== root || !basename(resolved).startsWith("eopd-lan-browser-")) throw new Error("Unexpected browser test profile location.");
  await rm(resolved, { recursive: true, force: true });
}

async function storedDevice(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open("eopd-lan-device-v1", 1);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      const { value, keys } = await new Promise((resolve, reject) => {
        const tx = db.transaction("identity", "readonly"), store = tx.objectStore("identity");
        const read = store.get("device"), allKeys = store.getAllKeys();
        tx.oncomplete = () => resolve({ value: read.result, keys: allKeys.result }); tx.onerror = () => reject(tx.error);
      });
      let privateExported = false;
      try { await globalThis.crypto.subtle.exportKey("jwk", value.keys.privateKey); privateExported = true; } catch { /* expected */ }
      return { deviceId: value.deviceId, fields: Object.keys(value).sort(), keyFields: Object.keys(value.keys).sort(),
        privateType: value.keys.privateKey.type, extractable: value.keys.privateKey.extractable, privateExported,
        publicKey: await globalThis.crypto.subtle.exportKey("jwk", value.keys.publicKey),
        session: value.session, storeKeys: keys, stores: [...db.objectStoreNames], localStorage: { ...globalThis.localStorage }, sessionStorage: { ...globalThis.sessionStorage },
        databases: (await globalThis.indexedDB.databases()).map(item => item.name) };
    } finally { db.close(); }
  });
}

test("browser keeps only a nonextractable device key and scoped metadata across reload and browser restart", async () => {
  const lan = await mockLan(), profile = await mkdtemp(join(tmpdir(), "eopd-lan-browser-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
    let page = await context.newPage(); await prepare(page, lan);
    const first = await storedDevice(page);
    expect(first).toMatchObject({ fields: ["deviceId", "keys", "session"], keyFields: ["privateKey", "publicKey"],
      privateType: "private", extractable: false, privateExported: false,
      session: { csrf: fixture.csrf, sessionId: fixture.sessionId, userId: fixture.userId }, storeKeys: ["device"], stores: ["identity"],
      localStorage: {}, sessionStorage: {}, databases: ["eopd-lan-device-v1"] });
    expect(first.session).toEqual({ csrf: fixture.csrf, sessionId: fixture.sessionId, userId: fixture.userId });
    expect(JSON.stringify(first)).not.toMatch(/one-use-synthetic-code|synthetic-capability|Bearer|diagnosis|patientName/);
    expect(JSON.stringify(first)).not.toContain(fixture.patientId);
    await page.reload(); expect(await storedDevice(page)).toEqual(first);
    await page.evaluate(async ({ moduleUrl, userId }) => { const device = await import(moduleUrl); await device.bindPreparedAccount(userId);
      await device.preparedRequest("/api/lan/v1/example", { syntheticNote: "test-only-visit" }, { accountId: userId }); }, { moduleUrl, userId: fixture.userId });
    await context.close(); context = null;
    context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
    page = await context.newPage(); await loopbackOnly(page, lan.origin); await page.goto(lan.origin); expect(await storedDevice(page)).toEqual(first);
    await page.evaluate(async ({ moduleUrl, userId }) => { const device = await import(moduleUrl); await device.bindPreparedAccount(userId);
      await device.preparedRequest("/api/lan/v1/example", { syntheticNote: "test-only-visit" }, { accountId: userId }); }, { moduleUrl, userId: fixture.userId });
    expect(JSON.stringify(await storedDevice(page))).not.toContain("test-only-visit");
    await page.evaluate(async moduleUrl => (await import(moduleUrl)).lockPreparedDevice(), moduleUrl);
    const locked = await storedDevice(page);
    expect(locked.deviceId).toBe(first.deviceId); expect(locked.publicKey).toEqual(first.publicKey);
    expect(locked.fields).toEqual(["deviceId", "keys"]); expect(locked.session).toBeUndefined();
    await expect(page.evaluate(async moduleUrl => (await import(moduleUrl)).preparedRequest("/api/lan/v1/example"), moduleUrl)).rejects.toThrow("Prepare this device online first.");
    expect(lan.verified).toEqual(["cloud-device", "redeem", "/api/lan/v1/example", "/api/lan/v1/example", "/api/lan/v1/access/logout"]);
    expect(lan.requests.every(request => request.authorization === undefined)).toBe(true);
  } finally {
    await context?.close(); await lan.close();
    await removeProfile(profile);
  }
});

test("browser rejects a substituted nonce session before posting protected data", async ({ page }) => {
  const lan = await mockLan();
  try {
    await prepare(page, lan); lan.invalidateNonce();
    await expect(page.evaluate(async ({ moduleUrl, userId }) => (await import(moduleUrl)).preparedRequest("/api/lan/v1/example", { syntheticNote: "blocked" }, { accountId: userId }), { moduleUrl, userId: fixture.userId })).rejects.toThrow("Prepared request identity changed.");
    expect(lan.requests.filter(request => request.path === "/api/lan/v1/example")).toHaveLength(0);
  } finally { await lan.close(); }
});

test("account change or signed-out restart locks the retained subject before any protected read", async ({ page }) => {
  const lan = await mockLan();
  try {
    await prepare(page, lan);
    await page.evaluate(async ({ moduleUrl, nextAccount }) => (await import(moduleUrl)).bindPreparedAccount(nextAccount), { moduleUrl, nextAccount: randomUUID() });
    expect(lan.verified).toEqual(["cloud-device", "redeem", "/api/lan/v1/access/logout"]);
    expect((await storedDevice(page)).session).toBeUndefined();
    await expect(page.evaluate(async ({ moduleUrl, userId }) => (await import(moduleUrl)).preparedRequest("/api/lan/v1/example", null, { accountId: userId }), { moduleUrl, userId: fixture.userId })).rejects.toThrow("Prepare this device online first.");
    expect(lan.requests.filter(request => request.path === "/api/lan/v1/example")).toHaveLength(0);
    await prepare(page, lan); await page.reload();
    await page.evaluate(async moduleUrl => (await import(moduleUrl)).bindPreparedAccount(null), moduleUrl);
    expect((await storedDevice(page)).session).toBeUndefined();
  } finally { await lan.close(); }
});

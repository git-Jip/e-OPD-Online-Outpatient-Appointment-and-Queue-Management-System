import { canonical } from "../../../shared/lanProtocol.js";

const encode = value => new TextEncoder().encode(canonical(value));
const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
const digest = async value => hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? new TextEncoder().encode(value) : encode(value)));
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
let activeAccount = null;

async function deviceStore(action, value) {
  if (!globalThis.isSecureContext) throw new Error("Use the trusted clinic HTTPS origin.");
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("eopd-lan-device-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("identity");
    request.onerror = () => reject(request.error); request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("identity", action === "get" ? "readonly" : "readwrite");
      const store = tx.objectStore("identity");
      const request = ["get", "review", "lock"].includes(action) ? store.get("device") : store.put(value, "device");
      if (action === "review") request.onsuccess = () => {
        const current = request.result;
        if (current?.session?.sessionId !== value.sessionId || current.session.userId !== value.userId || activeAccount !== value.userId) return tx.abort();
        store.put({ ...current, session: { ...current.session, reviewScope: value.scope } }, "device");
      };
      if (action === "lock") request.onsuccess = () => {
        const current = request.result;
        if (current?.session?.sessionId !== value.sessionId || current.session.userId !== value.userId) return;
        delete current.session;
        store.put(current, "device");
      };
      tx.oncomplete = () => resolve(request.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error("Prepared account changed."));
    });
  } finally { db.close(); }
}
async function deviceIdentity() {
  let identity = await deviceStore("get");
  if (!identity) {
    const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    identity = { deviceId: crypto.randomUUID(), keys };
    await deviceStore("put", identity);
  }
  if (identity.keys.privateKey.extractable || identity.keys.privateKey.type !== "private") throw new Error("Invalid prepared device key.");
  return identity;
}
const signDevice = async (identity, value) => base64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, identity.keys.privateKey, encode(value)));
async function post(path, body, csrf) {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-LAN-CSRF": csrf } : {}) }, body: JSON.stringify(body) });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw Object.assign(new Error(result.message ?? "Clinic device preparation or access is required."), {
      statusCode: response.status, code: result.code ?? "LAN_ACCESS_REQUIRED",
    });
  }
  return response.json();
}

// onlinePrepare must use the existing authenticated cloud API and MFA flow.
// The authentication token never enters this module, IndexedDB or a LAN request.
async function prepareDeviceOnce({ accountId, doctorId, selectedPatientIds, onlinePrepare }) {
  if (!accountId) throw new Error("Sign in with the personnel account being prepared.");
  await bindPreparedAccount(accountId);
  const identity = await deviceIdentity();
  const publicKey = await crypto.subtle.exportKey("jwk", identity.keys.publicKey);
  const challenge = await post("/api/lan/v1/access/challenge", { deviceId: identity.deviceId, doctorId, publicKey });
  const prepared = await onlinePrepare({ challenge, devicePublicKey: publicKey,
    deviceProof: await signDevice(identity, challenge.payload), selectedPatientIds });
  if (prepared.localOrigin !== location.origin || prepared.userId !== accountId) throw new Error("Preparation belongs to another clinic origin or account.");
  const deviceProof = await signDevice(identity, { kind: "REDEEM_DEVICE", codeHash: await digest(prepared.code),
    challengeHash: await digest(challenge), serverId: challenge.payload.serverId });
  const session = await post("/api/lan/v1/access/redeem", { challengeId: challenge.payload.id, code: prepared.code, deviceProof });
  if (session.userId !== accountId) throw new Error("Prepared session belongs to another account.");
  await deviceStore("put", { ...identity, session: { csrf: session.csrf, sessionId: session.sessionId, userId: session.userId } });
  if (activeAccount !== accountId) { await lockPreparedDevice(); throw new Error("The preparing account changed."); }
  return { expiresAt: session.expiresAt };
}

export async function prepareDevice(options) {
  if (!navigator.locks) throw new Error("Use a supported browser for clinic device preparation.");
  return navigator.locks.request("eopd-lan-device-preparation", () => prepareDeviceOnce(options));
}

export async function preparedRequest(path, data = null, { accountId } = {}) {
  const identity = await deviceIdentity();
  if (!identity.session) throw new Error("Prepare this device online first.");
  if (!accountId || accountId !== identity.session.userId || activeAccount !== accountId) {
    await lockPreparedDevice();
    throw new Error("Prepared access was locked because the account changed.");
  }
  return performPreparedRequest(identity, path, data);
}

async function performPreparedRequest(identity, path, data = null) {
  const bodyHash = await digest(canonical(data));
  const nonce = await post("/api/lan/v1/access/nonce", { method: "POST", path, bodyHash }, identity.session.csrf);
  if (nonce.sessionId !== identity.session.sessionId || nonce.path !== path || nonce.method !== "POST" || nonce.bodyHash !== bodyHash) {
    throw new Error("Prepared request identity changed.");
  }
  const signature = await signDevice(identity, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce });
  const logout = path === "/api/lan/v1/access/logout";
  if (!logout && activeAccount !== identity.session.userId) throw new Error("Prepared account changed.");
  const result = await post(path, { proof: { nonceId: nonce.nonceId, nonce: nonce.nonce, signature }, ...(data === null ? {} : { data }) }, identity.session.csrf);
  if (!logout && activeAccount !== identity.session.userId) throw new Error("Prepared account changed.");
  return result;
}

export async function lockPreparedDevice() {
  const current = await deviceStore("get");
  if (!current?.session) return;
  // Forget local access before attempting a network logout. A stalled request
  // cannot retain recovery hints or erase a newly prepared session afterwards.
  await deviceStore("lock", { sessionId: current.session.sessionId, userId: current.session.userId });
  return performPreparedRequest(current, "/api/lan/v1/access/logout");
}

export async function bindPreparedAccount(accountId) {
  activeAccount = accountId ?? null;
  const current = await deviceStore("get");
  if (current?.session && current.session.userId !== accountId) await lockPreparedDevice();
}

// Stored metadata selects the key only. The server must verify its live cookie,
// nonce, device signature and signed daily grant before this identity is used.
export async function resumePreparedDevice() {
  const identity = await deviceStore("get");
  if (!identity?.session) return null;
  await bindPreparedAccount(identity.session.userId);
  const status = await preparedRequest("/api/lan/v1/access/status", null, { accountId: identity.session.userId });
  if (status.userId !== identity.session.userId || !reviewScope(status)) throw new Error("Prepared account changed.");
  // This is a navigation hint for authenticated cloud review after expiry. It
  // contains no clinical facts and never substitutes for local authorization.
  await deviceStore("review", { sessionId: identity.session.sessionId, userId: status.userId, scope: reviewScope(status) });
  return { ...status, accountId: status.userId };
}

function reviewScope(value) {
  return /^[a-f0-9-]{36}$/i.test(value?.scopeId ?? "") && /^[1-9]\d*$/.test(String(value?.epoch ?? ""))
    ? { scopeId: value.scopeId, epoch: String(value.epoch) } : null;
}

export async function resumePreparedReview() {
  const identity = await deviceStore("get"), scope = reviewScope(identity?.session?.reviewScope);
  if (!scope || !identity.session.userId) return null;
  return { ...scope, accountId: identity.session.userId, recoveryOnly: true };
}

export const hashPreparedCommand = command => digest(canonical(command));

export async function preparedSocketProof({ accountId }) {
  const identity = await deviceIdentity();
  if (!identity.session || activeAccount !== accountId || identity.session.userId !== accountId) throw new Error("Prepared account required.");
  const nonce = await post("/api/lan/v1/access/nonce", { method: "GET", path: "/api/lan/v1/socket", bodyHash: await digest(canonical(null)) }, identity.session.csrf);
  if (nonce.sessionId !== identity.session.sessionId || nonce.method !== "GET" || nonce.path !== "/api/lan/v1/socket" ||
      nonce.bodyHash !== await digest(canonical(null)) || activeAccount !== accountId) throw new Error("Prepared socket identity changed.");
  return { csrf: identity.session.csrf, proof: { nonceId: nonce.nonceId, nonce: nonce.nonce,
    signature: await signDevice(identity, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) } };
}

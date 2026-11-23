import { createEncryptedVault } from "./vault.js";
import { canCacheRequest, commandEntity, commandKind, getQueueSessionUpdate, isOfflinePersonnel, offlineError, requestPath, requestParams, responseKey, roleOf } from "./policy.js";
import { ensureEntities, ingestSessions, ingestResponse, localRead, projectCommand, reconcilePwaReceipt } from "./projections.js";
import { projectCertificate, readCertificate } from "./certificates.js";

const vault = createEncryptedVault();
const listeners = new Set();
let transport;
let activeId = null;
let activeAccount = null;
let online = true;
let syncing = null;
let generation = 0;
let unlockWrites = Promise.resolve();
let status = { pendingCount: 0, conflicts: [], syncing: false, error: "", expiresAt: null };
let expiryTimer;
const copy = value => structuredClone(value);
export const pwaOfflineDataEvent = "eopd:pwa-offline-data-changed";
const dataEvent = pwaOfflineDataEvent;
const event = type => globalThis.window?.dispatchEvent(new Event(type));
function publish(patch = {}) {
  status = { ...status, ...patch };
  for (const listener of listeners) listener(status);
}
function updateStatus(account = activeAccount) {
  publish({ pendingCount: account?.outbox?.filter(a => a.state !== "APPLIED").length ?? 0,
    conflicts: (account?.outbox ?? []).filter(a => a.state === "CONFLICT").map(a => ({ id: a.id, message: a.error ?? "This saved change needs review." })), expiresAt: account?.grant?.expiresAt ?? null });
  clearTimeout(expiryTimer);
  if (account?.grant) expiryTimer = setTimeout(() => { publish({ error: "Offline access has ended. Reconnect and sign in to continue. Saved changes remain protected on this device." }); }, Math.min(2_147_483_647, Math.max(0, new Date(account.grant.expiresAt).getTime() - Date.now()) + 10));
  // Do not keep command-line tests alive merely because a browser grant exists.
  expiryTimer?.unref?.();
}
function valid(account) {
  return Boolean(account?.grant?.token && account.user?.id === activeId && isOfflinePersonnel(account.user) && new Date(account.grant.expiresAt).getTime() > Date.now() && !account.user.mfa?.accessBlocked && !account.user.personnelPasswordSetupRequired);
}
async function current({ requireGrant = true } = {}) {
  if (!activeId) throw offlineError("Sign in while connected before using this device offline.");
  const id = activeId, epoch = generation;
  const account = await vault.read(id);
  if (epoch !== generation || activeId !== id) throw offlineError("Your sign-in changed. Reconnect to continue.");
  if (!account || requireGrant && !valid(account)) throw offlineError("Offline access is unavailable or has ended. Reconnect to continue. Your saved changes remain on this device.");
  activeAccount = account;
  return account;
}
// A slow encrypted read/save must never reopen an account after sign-out.
async function refreshAccount(id, epoch) {
  const account = await vault.read(id);
  if (epoch !== generation || activeId !== id) return false;
  activeAccount = account;
  return true;
}
function rememberUnlockedAccount(id, epoch) {
  const write = async () => {
    if (epoch === generation) await vault.setMetadata("unlockedAccount", id);
  };
  const pending = unlockWrites.then(write, write);
  unlockWrites = pending.catch(() => {});
  return pending;
}
export function initializePwaOffline(options) { transport = options.transport; }
export function getPwaOfflineStatus() { return status; }
export function subscribePwaOfflineStatus(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function isPwaOfflineUsable() { return valid(activeAccount); }
export function isPwaOfflineMode() { return !online && isPwaOfflineUsable(); }
export function setPwaOfflineConnectionAvailable(available) { online = Boolean(available); publish(); }

// Editors can stay open while a provisional concern gains its hospital ID.
// Resolve that identity before a normal online write can overtake its journal.
export async function resolvePwaConcernId(id) {
  if (!id || !activeId || roleOf(activeAccount?.user) !== "DOCTOR_SECRETARY") return id;
  const accountId = activeId, epoch = generation;
  const inspect = account => {
    const resolve = value => account.concernMappings?.[value] ?? account.mappings?.[value] ?? value;
    const canonicalId = resolve(id);
    const matches = action => action.changed?.some(key =>
      key.startsWith("concern:") && resolve(key.slice("concern:".length)) === canonicalId);
    const actions = (account.outbox ?? []).filter(matches);
    const creation = [...actions, ...(account.reviewHistory ?? [])].find(action => action.localIds?.concernId === id);
    return { canonicalId, actions, creation };
  };
  let account = await current({ requireGrant: false });
  let target = inspect(account);
  if (online && target.actions.some(action => action.state === "PENDING")) {
    // The shared promise also covers an already-running reconnect replay.
    try { await syncPwaOffline(); } catch { /* Inspect the retained target below. */ }
    if (accountId !== activeId || epoch !== generation) throw offlineError("Your sign-in changed. Reopen the concern to continue.");
    account = await current({ requireGrant: false });
    target = inspect(account);
  }
  if (target.actions.some(action => action.state === "CONFLICT") ||
      target.creation?.state === "CONFLICT") {
    throw offlineError("This concern has a saved change that needs review. Open the offline status to resolve it before saving again.");
  }
  if (online && target.actions.some(action => action.state === "PENDING")) {
    throw offlineError("This concern is still synchronizing. Keep your edits and retry after the connection is restored.");
  }
  if (online && target.creation && target.canonicalId === id) {
    throw offlineError("This concern has not been added to the hospital records. Keep your wording and review its saved change in the offline status.");
  }
  if (account.entities?.concerns?.[target.canonicalId]?.isActive === false) {
    throw offlineError("This concern has been removed. Close the editor and choose an active concern.");
  }
  return target.canonicalId;
}

export function getPwaPendingReports() {
  const account = activeAccount;
  if (!activeId || account?.user?.id !== activeId || roleOf(account.user) !== "OPD_STAFF") return [];
  return (account.outbox ?? [])
    .filter(action => action.state !== "APPLIED" && commandKind(action, account.user) === "report")
    .map(({ id, data, state, error }) => ({ id, ...data, state, error }))
    .reverse();
}

function targetEntity(config, kind, account) {
  if (kind === "signature") return { kind: "signature", id: account.grant.doctorId };
  if (kind === "certificateFromRequest") return { kind: "medicalRequest", id: requestPath(config).split("/")[4] };
  return commandEntity(config, kind);
}

export async function lockPwaOfflineUser() {
  generation += 1; activeId = null; activeAccount = null;
  clearTimeout(expiryTimer);
  publish({ pendingCount: 0, conflicts: [], error: "", expiresAt: null });
  await rememberUnlockedAccount(null, generation).catch(() => {});
}

export async function setPwaOfflineUser(user) {
  if (!user?.id || !isOfflinePersonnel(user) || user.mfa?.accessBlocked || user.personnelPasswordSetupRequired) { await lockPwaOfflineUser(); return; }
  if (activeId !== user.id) { generation += 1; activeAccount = null; }
  activeId = user.id;
  const epoch = generation;
  // Online access must not depend on a browser supporting IndexedDB.
  try {
    await vault.mutate(user.id, account => {
      if (epoch !== generation || activeId !== user.id) return;
      const value = account ?? { user, responses: [], outbox: [], mappings: {}, versions: {}, doctors: [] };
      value.user = copy(user);
      if (value.grant?.role !== roleOf(user)) value.grant = null;
      return { value };
    });
    if (!await refreshAccount(user.id, epoch)) return;
    await rememberUnlockedAccount(user.id, epoch);
    if (epoch === generation) updateStatus();
  } catch { if (epoch === generation) publish({ error: "This browser could not protect offline data. You can continue while connected." }); }
}

export async function restorePwaOfflineUser() {
  const epoch = generation;
  const id = await vault.getMetadata("unlockedAccount");
  if (!id || epoch !== generation) return null;
  const account = await vault.read(id);
  if (epoch !== generation) return null;
  activeId = id; activeAccount = account;
  updateStatus();
  return valid(account) ? copy(account.user) : null;
}

function captureMetadata(account, config, data) {
  const key = responseKey(config);
  account.responses ??= [];
  const index = account.responses.findIndex(r => responseKey(r) === key);
  const record = { url: requestPath(config), params: requestParams(config), data: copy(data) };
  if (index < 0) account.responses.push(record); else account.responses[index] = record;
  // Bound the encrypted snapshot; the server bootstrap is the authoritative
  // scoped base, and extra visited-page variants are only a convenience.
  if (account.responses.length > 200) account.responses.splice(0, account.responses.length - 200);
  ingestResponse(account, config, data);
  const path = requestPath(config);
  if (path === "/doctor/managed-concerns") {
    for (const concern of data.concerns ?? []) account.versions[`concern:${concern.id}`] = concern.updatedAt;
  }
  if (path === "/doctor/price-rules") account.priceRules = data.priceRules;
  if (path === "/doctor/profile/signature") account.signature = data.signature ? { ...copy(data.signature), revision: data.revision ?? data.signature.revision ?? 0 } : null;
  if (path === "/doctor/certificates/patients") {
    const existing = account.certificatePatients ?? { patients: [] };
    const byId = new Map(existing.patients.map(p => [p.id, p]));
    for (const row of data.patients ?? []) byId.set(row.id, row);
    account.certificatePatients = { ...data, patients: [...byId.values()] };
  }
}

export async function authorizePwaOffline(user) {
  if (!online || !transport || activeId !== user?.id || !isOfflinePersonnel(user)) return;
  const epoch = generation;
  try {
    let deviceId = await vault.getMetadata("deviceId");
    if (!deviceId) { deviceId = crypto.randomUUID(); await vault.setMetadata("deviceId", deviceId); }
    const { data } = await transport({ method: "post", url: "/pwa/bootstrap", data: { deviceId }, timeout: 120000 });
    if (epoch !== generation || activeId !== user.id || !online) return;
    if (data.grant.userId !== user.id || data.grant.role !== roleOf(user)) throw offlineError("The offline authorization did not match this account.");
    await vault.mutate(user.id, old => {
      if (epoch !== generation || activeId !== user.id) return;
      // Never replace projections while there is unacknowledged local work.
      if (old?.outbox?.some(a => a.state !== "APPLIED")) return { result: false };
      const concernMappings = old?.grant?.doctorId === data.grant.doctorId ? old?.concernMappings ?? {} : {};
      const value = { user: copy(user), grant: data.grant, responses: [], doctors: data.snapshot.doctors ?? [], versions: data.snapshot.versions ?? {}, outbox: [], reviewHistory: old?.reviewHistory ?? [], mappings: { ...concernMappings }, concernMappings, preparedAt: data.snapshot.preparedAt };
      ensureEntities(value);
      ingestSessions(value, data.snapshot.sessions);
      for (const r of data.snapshot.responses) captureMetadata(value, r, r.data);
      return { value, result: true };
    });
    if (!await refreshAccount(user.id, epoch)) return;
    await rememberUnlockedAccount(user.id, epoch);
    if (epoch !== generation) return;
    publish({ error: "" }); updateStatus(); event(dataEvent);
    if (globalThis.navigator?.storage?.persist) void navigator.storage.persist().catch(() => {});
  } catch (error) {
    if (epoch === generation) publish({ error: error.response?.data?.message ?? "Offline access could not be prepared. Keep the app connected and try again." });
    throw error;
  }
}

export async function cachePwaResponse(config, data) {
  if (!activeId || !data) return;
  // Offline patient details are projected from the scoped snapshot.
  if (/^\/doctor\/appointments\/[^/]+\/patient$/.test(requestPath(config))) return;
  const pictureWrite = roleOf(activeAccount?.user) === "DOCTOR" &&
    ["put", "delete"].includes(config.method?.toLowerCase()) && requestPath(config) === "/doctor/profile/picture";
  const session = getQueueSessionUpdate(config, activeAccount?.user, data);
  const certificate = data.certificate;
  const issuedRemoval = roleOf(activeAccount?.user) === "DOCTOR" && config.method?.toLowerCase() === "post" &&
    certificate?.status === "ISSUED" && certificate.archivedAt &&
    requestPath(config) === `/doctor/certificates/${certificate.id}/archive`;
  const concernWrite = roleOf(activeAccount?.user) === "DOCTOR_SECRETARY" &&
    ["post", "put", "delete"].includes((config.method ?? "get").toLowerCase()) &&
    /^\/doctor\/managed-concerns(?:\/[^/]+)?$/.test(requestPath(config));
  if (!session && !concernWrite && !issuedRemoval && !pictureWrite && !canCacheRequest(config, activeAccount?.user)) return;
  const id = activeId, epoch = generation;
  await vault.mutate(id, account => {
    if (epoch !== generation || activeId !== id) return;
    if (!account?.grant) return;
    if (issuedRemoval) {
      const row = ensureEntities(account).certificates[certificate.id];
      if (row) row.archivedAt = certificate.archivedAt;
      return { value: account };
    }
    if (pictureWrite) {
      const doctorId = account.grant?.doctorId;
      account.user.profilePicture = data.picture;
      account.doctors = (account.doctors ?? []).map(doctor => doctor.id === doctorId
        ? { ...doctor, profilePicture: data.picture, profilePictureRevision: data.revision } : doctor);
      account.responses = account.responses.filter(record => record.url !== `/doctors/${doctorId}/picture`);
      for (const record of account.responses) {
        if (record.url === "/doctor/profile" && record.data?.profile) {
          record.data.profile.profilePicture = data.picture;
          record.data.profile.profilePictureRevision = data.revision;
        }
      }
      captureMetadata(account, { url: "/doctor/profile/picture" }, data);
      return { value: account };
    }
    if (account.outbox.some(a => a.state !== "APPLIED") &&
        !/^\/doctors\/[^/]+\/picture$/.test(requestPath(config))) return;
    if (session) ingestSessions(account, [session]);
    else if (concernWrite) {
      const concerns = ensureEntities(account).concerns;
      if (data.concern?.id) {
        concerns[data.concern.id] = { ...data.concern, isActive: true };
        account.versions[`concern:${data.concern.id}`] = data.concern.updatedAt;
      } else if ((config.method ?? "").toLowerCase() === "delete") {
        const concernId = requestPath(config).split("/")[3];
        if (concerns[concernId]) concerns[concernId].isActive = false;
      }
    }
    else captureMetadata(account, config, data);
    return { value: account };
  });
  await refreshAccount(id, epoch);
}

export async function getPwaCachedResponse(config) {
  const account = await current();
  if (!canCacheRequest({ ...config, method: "get" }, account.user) && requestPath(config) !== "/auth/me") throw offlineError("This action needs a connection.");
  const data = readCertificate(account, config) ?? localRead(account, config);
  if (data) return copy(data);
  const exact = account.responses.find(r => responseKey(r) === responseKey(config));
  if (exact) return copy(exact.data);
  const base = account.responses.find(r => r.url === requestPath(config) && !Object.keys(r.params ?? {}).length);
  if (base) return copy(base.data);
  throw offlineError("This information has not been saved on this device. Reconnect to load it.");
}

function parsedConfig(config) {
  let data = config.data;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { throw offlineError("This action needs a connection."); } }
  if (data && (typeof data !== "object" || data instanceof FormData || data instanceof Blob)) throw offlineError("File uploads need a connection.");
  return { url: requestPath(config), method: (config.method ?? "get").toUpperCase(), params: requestParams(config), data: copy(data ?? {}) };
}

export async function handlePwaOfflineRequest(config) {
  if (online) return null;
  if ((config.method ?? "get").toLowerCase() === "get") return { status: 200, statusText: "Saved on this device", headers: {}, data: await getPwaCachedResponse(config) };
  const normalized = parsedConfig(config), account = await current(), kind = commandKind(normalized, account.user);
  if (!kind) throw offlineError("This action needs a connection. Your other saved work stays on this device.");
  const id = activeId, epoch = generation;
  const result = await vault.mutate(id, before => {
    if (epoch !== generation || !valid(before)) throw offlineError("Offline access has ended. Reconnect to continue.");
    if (before.outbox.length >= 1000) throw offlineError("This device has many saved changes. Reconnect to synchronize before adding more.");
    const action = { id: crypto.randomUUID(), method: normalized.method, url: normalized.url, data: normalized.data, createdAt: new Date().toISOString(), localIds: {}, dependsOn: [], state: "PENDING", grantToken: before.grant.token };
    const entity = targetEntity(normalized, kind, before);
    if (entity) {
      const key = `${entity.kind}:${entity.id}`;
      action.baseVersion = before.versions[key];
      const resolve = value => entity.kind === "concern" ? mapped(value, before.mappings) : value;
      const previous = before.outbox.filter(a => a.state !== "APPLIED" &&
        (a.changed?.some(changed => resolve(changed) === key) ||
          Object.values(a.localIds ?? {}).some(localId => resolve(localId) === entity.id)));
      action.dependsOn = previous.map(a => a.id);
      if (!action.baseVersion && !previous.length) throw offlineError("This record was not authorized for offline changes. Reconnect to load it.");
    }
    // A new visit, certificate, or payment may refer to a locally created record.
    const bodyText = JSON.stringify(normalized.data);
    for (const prior of before.outbox.filter(a => a.state !== "APPLIED")) {
      if (Object.values(prior.localIds ?? {}).some(localId => bodyText.includes(localId) || normalized.url.includes(localId))) action.dependsOn.push(prior.id);
      if (kind === "walkIn" && Array.isArray(normalized.data.concernSelections) && normalized.data.concernSelections.some(selected =>
        prior.changed?.some(key => mapped(key, before.mappings) === `concern:${mapped(selected.id, before.mappings)}`))) {
        action.dependsOn.push(prior.id);
      }
    }
    if (roleOf(before.user) === "DOCTOR" && ["offlineCompletion", "diagnosis", "cancel"].includes(kind)) {
      const appointment = before.entities?.appointments?.[normalized.url.split("/")[3]];
      const sessionId = appointment?.queue?.session?.id;
      if (sessionId) {
        const clinicKeys = new Set([`queueSession:${sessionId}`]);
        for (const row of Object.values(before.entities.appointments)) if (row.queue?.session?.id === sessionId) {
          clinicKeys.add(`appointment:${row.id}`); clinicKeys.add(`queue:${row.queue.id}`);
        }
        const previousClinicAction = before.outbox.findLast(prior => prior.state !== "APPLIED" &&
          prior.changed?.some(key => clinicKeys.has(mapped(key, before.mappings))));
        if (previousClinicAction) action.dependsOn.push(previousClinicAction.id);
      }
    }
    action.dependsOn = [...new Set(action.dependsOn)];
    if (kind === "certificateFinish") {
      const signature = before.outbox.findLast(a => a.state !== "APPLIED" && a.changed?.includes(`signature:${before.grant.doctorId}`));
      if (signature) action.dependsOn = [...new Set([...action.dependsOn, signature.id])];
    }
    const projection = projectCommand(before, normalized, kind, action) ?? projectCertificate(before, normalized, kind, action);
    if (!projection) throw offlineError("This action needs a connection.");
    action.changed = projection.changed;
    before.outbox.push(action);
    return { value: before, result: projection.data };
  });
  if (await refreshAccount(id, epoch)) { updateStatus(); event(dataEvent); }
  return { status: 200, statusText: "Saved on this device", headers: {}, data: { ...result, offlinePending: true } };
}

function mapped(value, mapping) {
  if (typeof value === "string") return mapping[value] ?? value.replace(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi, id => mapping[id] ?? id);
  if (Array.isArray(value)) return value.map(v => mapped(v, mapping));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) => [mapping[key] ?? key, mapped(v, mapping)]));
  return value;
}
function wireAction(entry, account) {
  if (entry.wire) return entry.wire;
  const config = mapped({ method: entry.method, url: entry.url, data: entry.data }, account.mappings);
  const kind = commandKind(config, account.user);
  const entity = targetEntity(config, kind, account);
  // Dependency receipts may have replaced a provisional record with its real ID.
  const key = entity ? `${entity.kind}:${entity.id}` : null;
  const predecessors = account.outbox.filter(a => entry.dependsOn.includes(a.id) && a.state === "APPLIED");
  if (kind === "walkIn" && Array.isArray(config.data.concernSelections)) {
    config.data.concernSelections = config.data.concernSelections.map(selection => {
      const concernKey = `concern:${selection.id}`;
      // Only an applied predecessor from this journal can replace a provisional
      // concern revision. Unrelated catalog edits must still become conflicts.
      const changed = predecessors.some(action => mapped(action.changed ?? [], account.mappings).includes(concernKey));
      return changed && account.versions[concernKey]
        ? { ...selection, updatedAt: account.versions[concernKey] } : selection;
    });
  }
  const changedByDependency = predecessors.some(a => mapped(a.changed ?? [], account.mappings).includes(key));
  const baseVersion = changedByDependency ? account.versions[key] : entry.baseVersion;
  return { id: entry.id, ...config, createdAt: entry.createdAt, ...(baseVersion ? { baseVersion } : {}), ...(entry.localId ? { localId: entry.localId } : {}), localIds: entry.localIds, dependsOn: entry.dependsOn };
}

export async function syncPwaOffline() {
  if (syncing) return syncing;
  if (!online || !activeId || !transport) return;
  const id = activeId, epoch = generation;
  const perform = async () => {
    publish({ syncing: true, error: "" });
    try {
      while (online && activeId === id && generation === epoch) {
        const account = await current({ requireGrant: false });
        // A failed visit must not hold up a different patient's work. Dependent
        // operations stay with their rejected predecessor and are never sent
        // using provisional IDs or a stale version.
        const blocked = account.outbox.filter(a => a.state === "PENDING" && a.dependsOn.some(id => account.outbox.find(p => p.id === id)?.state === "CONFLICT"));
        if (blocked.length) {
          await vault.mutate(id, before => {
            for (const action of before.outbox) if (blocked.some(b => b.id === action.id)) {
              action.state = "CONFLICT";
              action.error = "An earlier change for this record needs review. This related change is also retained on this device.";
            }
            return { value: before };
          });
          continue;
        }
        const next = account.outbox.find(a => a.state === "PENDING" && a.dependsOn.every(id => account.outbox.find(p => p.id === id)?.state === "APPLIED"));
        if (!next) break;
        const wire = await vault.mutate(id, before => {
          const entry = before.outbox.find(a => a.id === next.id);
          if (entry.state !== "PENDING") return { result: null };
          entry.wire ??= wireAction(entry, before);
          return { value: before, result: { action: entry.wire, grantToken: entry.grantToken } };
        });
        if (epoch !== generation || activeId !== id) return;
        if (!wire) continue;
        let result;
        try { result = (await transport({ method: "post", url: "/pwa/actions", data: wire, timeout: 120000 })).data; }
        catch (error) {
          if ([400, 403, 404, 409, 410, 422].includes(error.response?.status)) {
            const message = error.response?.data?.message ?? "This saved change needs review before it can be synchronized.";
            await vault.mutate(id, before => {
              const entry = before.outbox.find(a => a.id === next.id);
              entry.state = "CONFLICT"; entry.error = message;
              return { value: before };
            });
            continue;
          }
          throw error;
        }
        const resultState = result?.status === "applied" ? "APPLIED" : result?.status === "conflict" ? "CONFLICT" : null;
        if (!resultState) throw new Error("The server did not acknowledge the saved change.");
        await vault.mutate(id, before => {
          const entry = before.outbox.find(a => a.id === next.id);
          if (resultState === "CONFLICT") {
            entry.state = "CONFLICT"; entry.error = result.response?.data?.message ?? "The shared record changed. This local change is retained for review.";
          } else {
            entry.state = "APPLIED";
            const mapping = result.mapping ?? {};
            before.mappings = { ...before.mappings, ...mapping };
            const localConcernId = entry.localIds?.concernId;
            if (localConcernId && mapping[localConcernId]) {
              const concernMappings = Object.entries(before.concernMappings ?? {}).filter(([id]) => id !== localConcernId);
              before.concernMappings = Object.fromEntries([...concernMappings, [localConcernId, mapping[localConcernId]]].slice(-1000));
            }
            before.entities = mapped(before.entities, mapping);
            before.responses = mapped(before.responses, mapping);
            before.certificatePatients = mapped(before.certificatePatients, mapping);
            reconcilePwaReceipt(before, entry, result, mapping);
            before.versions = { ...before.versions, ...(result.versions ?? {}) };
            entry.receipt = { id: result.actionId ?? entry.id, receivedAt: result.receivedAt };
          }
          return { value: before };
        });
        if (!await refreshAccount(id, epoch)) return;
        updateStatus(); event(dataEvent);
      }
    } catch (error) {
      if (epoch === generation) publish({ error: error.response?.data?.message ?? "Saved changes remain on this device. Synchronization will retry when the connection is available." });
      throw error;
    } finally {
      if (await refreshAccount(id, epoch)) updateStatus();
      publish({ syncing: false });
    }
  };
  // The same account in two tabs cannot replay different outbox heads at once.
  syncing = (globalThis.navigator?.locks?.request
    ? navigator.locks.request(`eopd-pwa-sync:${id}`, perform) : perform()).finally(() => { syncing = null; });
  return syncing;
}

export async function getPwaOfflineReviewCopy() {
  const account = await current({ requireGrant: false });
  return { exportedAt: new Date().toISOString(), accountEmail: account.user.email,
    changes: copy([...(account.reviewHistory ?? []), ...account.outbox.filter(a => a.state !== "APPLIED")]) };
}

// This deliberately reloads a complete canonical snapshot, rather than trying
// to undo projections that may contain later dependent changes. Rejected work
// remains encrypted in reviewHistory and can still be exported after recovery.
export async function discardPwaOfflineConflicts() {
  if (!online || !transport) throw offlineError("Reconnect before resolving saved changes.");
  await syncPwaOffline();
  const account = await current({ requireGrant: false });
  if (account.outbox.some(a => a.state === "PENDING")) throw offlineError("Synchronize the remaining saved changes first.");
  const conflicts = account.outbox.filter(a => a.state === "CONFLICT");
  if (!conflicts.length) return;
  const id = activeId, epoch = generation;
  const { data } = await transport({ method: "post", url: "/pwa/bootstrap", data: { deviceId: account.grant.deviceId }, timeout: 120000 });
  if (epoch !== generation || !online || data.grant.userId !== id || data.grant.role !== roleOf(account.user)) throw offlineError("Your session changed. Review the saved changes again.");
  await vault.mutate(id, before => {
    if (epoch !== generation || !online) throw offlineError("Your session changed. Review the saved changes again.");
    if (before.outbox.some(a => a.state === "PENDING") || before.outbox.filter(a => a.state === "CONFLICT").some(a => !conflicts.some(c => c.id === a.id))) throw offlineError("More changes were saved. Synchronize them before continuing.");
    const concernMappings = before.grant?.doctorId === data.grant.doctorId ? before.concernMappings ?? {} : {};
    const value = { user: before.user, grant: data.grant, responses: [], doctors: data.snapshot.doctors ?? [], versions: data.snapshot.versions ?? {}, outbox: [], mappings: { ...concernMappings }, concernMappings,
      reviewHistory: [...(before.reviewHistory ?? []), ...conflicts.map(a => ({ ...a, discardedAt: new Date().toISOString() }))], preparedAt: data.snapshot.preparedAt };
    ensureEntities(value);
    ingestSessions(value, data.snapshot.sessions);
    for (const r of data.snapshot.responses) captureMetadata(value, r, r.data);
    return { value };
  });
  if (await refreshAccount(id, epoch)) { publish({ error: "" }); updateStatus(); event(dataEvent); }
}

export async function savePwaOfflineSignature(dataUrl) {
  return (await handlePwaOfflineRequest({ method: "put", url: "/doctor/profile/signature", data: { dataUrl } })).data;
}

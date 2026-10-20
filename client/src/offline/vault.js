import { OFFLINE_ACTIONS, canonicalJson } from "../../../shared/offlineProtocol.js";
import { verifyOfflineGrant } from "./grant.js";
import { verifyOfflineSnapshot } from "./snapshot.js";
import { createOfflineClock } from "./offlineClock.js";
import { base64url, decryptVaultRecord, encryptVaultRecord, fromBase64url, importDataKey, importInstallationKey, randomBytes,
  sealRecoveryKey, signOfflineMessage, unwrapVaultKey, vaultIdentity, wrapVaultKey } from "./vaultCrypto.js";
import { onVaultLock, vaultGeneration } from "./vaultLock.js";
import { deleteVaultPartition, vaultGet, vaultRows, vaultTransaction } from "./vaultDatabase.js";
import { offlineActionDependencies, offlineActionDigest, offlinePayloadDigest } from "./actionQueue.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const vaultPartition = (identity) => Object.values(vaultIdentity(identity)).join(":");
export const listOfflineVaults = () => vaultRows("vaults");
export const getOfflineVault = (key) => vaultGet("vaults", key);
const recordKey = (partition, id) => `${partition}:${id}`;
const grantExpected = (header) => ({ ...header.identity, installationId: header.installationId, keyThumbprint: header.keyThumbprint,
  role: header.role, doctorId: header.doctorId, queueSessionId: header.queueSessionId, manifestHash: header.manifestHash });

export async function createSealedVault({ identity, installationId, publicKey, privateJwk, keyThumbprint, phrase, trustedKeys, recovery, accessStyle = "passphrase" }) {
  const binding = vaultIdentity(identity);
  const partition = vaultPartition(binding);
  if (await getOfflineVault(partition)) throw new Error("This vault already exists. Its saved work has been preserved.");
  const rawKey = randomBytes(32);
  try {
    const dataKey = await importDataKey(rawKey);
    const wrapper = await wrapVaultKey(rawKey, phrase, binding);
    const autoKey = accessStyle === "open-session"
      ? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
      : null;
    const autoWrapper = autoKey
      ? await encryptVaultRecord(autoKey, binding, "data-key", "device-unlock", base64url(rawKey))
      : null;
    const installationRecord = await encryptVaultRecord(dataKey, binding, "installation-key", "installation", privateJwk);
    const escrow = await sealRecoveryKey(rawKey, recovery.publicKey, recovery.kid, {
      purpose: "eopd:offline-vault-escrow:v1", ...binding, envelopeVersion: 1,
    });
    const header = { key: partition, v: 1, identity: binding, installationId, publicKey, keyThumbprint, wrapper, trustedKeys,
      accessStyle, ...(autoWrapper ? { autoWrapper } : {}),
      escrow, state: "PREPARING", role: null, doctorId: null, queueSessionId: null, manifestHash: null, grant: null, lastObservedAt: null };
    const credential = await importInstallationKey(privateJwk);
    await vaultTransaction(["vaults", "records", "deviceKeys"], "readwrite", ({ vaults, records, deviceKeys }) => {
      vaults.add(header);
      records.add({ key: recordKey(partition, "installation-key"), partition, id: "installation-key", type: "installation", envelope: installationRecord });
      // For open-dashboard vaults the non-extractable browser key unwraps the
      // DEK on this device until the signed grant expires. Browser-profile
      // access therefore grants local clinic access during that window.
      deviceKeys.add({ key: partition, credential, ...(autoKey ? { autoKey } : {}) });
    });
    return { header, escrow, session: makeSession(header, { dataKey, installationKey: credential }, "preparing") };
  } finally { rawKey.fill(0); }
}

async function unwrapSession(header, phrase, mode, verifiedGrant) {
  if (header.v !== 1) throw new Error("A compatible e-OPD version is needed to open this vault. Saved work has been preserved.");
  const rawKey = await unwrapVaultKey(header.wrapper, phrase, header.identity);
  return sessionFromRawKey(header, rawKey, mode, verifiedGrant);
}

async function sessionFromRawKey(header, rawKey, mode, verifiedGrant) {
  try {
    const dataKey = await importDataKey(rawKey);
    const record = await vaultGet("records", recordKey(header.key, "installation-key"));
    if (!record) throw new Error("The installation key is unavailable. Keep this vault and use online recovery.");
    const jwk = await decryptVaultRecord(dataKey, header.identity, "installation-key", "installation", record.envelope);
    return makeSession(header, { dataKey, installationKey: await importInstallationKey(jwk) }, mode, verifiedGrant);
  } finally { rawKey.fill(0); }
}

async function unwrapDeviceSession(header, mode, verifiedGrant) {
  if (header.v !== 1 || header.accessStyle !== "open-session" || !header.autoWrapper) {
    throw new Error("This saved workspace needs one online recovery before automatic reopening.");
  }
  const stored = await vaultGet("deviceKeys", header.key);
  const key = stored?.autoKey;
  if (!key || key.type !== "secret" || key.extractable || key.algorithm?.name !== "AES-GCM"
      || !key.usages.includes("decrypt")) throw new Error("This device's offline unlock key is unavailable.");
  const encoded = await decryptVaultRecord(key, header.identity, "data-key", "device-unlock", header.autoWrapper);
  const rawKey = fromBase64url(encoded, 43);
  if (rawKey.length !== 32) throw new Error("Invalid device unlock key.");
  return sessionFromRawKey(header, rawKey, mode, verifiedGrant);
}

export async function unlockOpenSessionVault(key) {
  const header = await getOfflineVault(key);
  if (!header?.grant || header.state !== "ACTIVE") throw new Error("Finish preparing this vault online before reopening it.");
  const grant = await verifyOfflineGrant(header.grant, header.trustedKeys, grantExpected(header));
  return unwrapDeviceSession(header, "normal", grant);
}

export async function unlockOfflineVault(key, phrase) {
  const header = await getOfflineVault(key);
  if (!header?.grant || header.state !== "ACTIVE") throw new Error("Finish preparing this vault online before unlocking it.");
  const grant = await verifyOfflineGrant(header.grant, header.trustedKeys, grantExpected(header));
  return unwrapSession(header, phrase, "normal", grant);
}
export async function unlockVaultForDrain(key, phrase) {
  const header = await getOfflineVault(key);
  if (!header?.grant) throw new Error("This vault has no activated capture provenance.");
  // This is a real online request with the existing ephemeral token provider.
  // No caller-supplied boolean or cached account can authorize drain mode.
  const { offlineService } = await import("../services/offlineService.js");
  const online = await offlineService.drainAccess(header.identity.deviceId);
  if (online.ownerUserId !== header.identity.ownerUserId || online.deviceId !== header.identity.deviceId
      || online.keyThumbprint !== header.keyThumbprint) throw new Error("Sign in to the original account before opening pending work.");
  const grant = await verifyOfflineGrant(header.grant, header.trustedKeys, grantExpected(header), { now: new Date(online.serverNow), allowExpired: true });
  return unwrapSession(header, phrase, "drain", grant);
}
export async function unlockOpenSessionVaultForDrain(key) {
  const header = await getOfflineVault(key);
  if (!header?.grant || header.accessStyle !== "open-session") throw new Error("This vault has no automatic recovery access.");
  const { offlineService } = await import("../services/offlineService.js");
  // The current signed-in personnel session already passed the normal device
  // authority gate. The saved device key replaces the older escrow recovery
  // flow, which required an extra Clerk password prompt.
  const online = await offlineService.deviceStatus(header.identity.deviceId);
  if (online.ownerUserId !== header.identity.ownerUserId || online.deviceId !== header.identity.deviceId
      || online.keyThumbprint !== header.keyThumbprint) throw new Error("Sign in to the original account before syncing saved work.");
  const grant = await verifyOfflineGrant(header.grant, header.trustedKeys, grantExpected(header), { now: new Date(online.serverNow), allowExpired: true });
  return unwrapDeviceSession(header, "drain", grant);
}
export async function abandonOpenSessionVault(key) {
  const header = await getOfflineVault(key);
  if (!header || header.accessStyle !== "open-session" || !header.grantId) {
    throw new Error("This saved workspace cannot be discarded automatically.");
  }
  const credential = (await vaultGet("deviceKeys", key))?.credential;
  if (!credential || credential.type !== "private" || credential.extractable) {
    throw new Error("The original device credential is unavailable. Keep the saved workspace for review.");
  }
  const message = { purpose: "eopd:offline:abandon", deviceId: header.identity.deviceId,
    vaultId: header.identity.vaultId, grantId: header.grantId };
  const signature = await signOfflineMessage(credential, message);
  const { offlineService } = await import("../services/offlineService.js");
  await offlineService.abandonVault(header.identity.vaultId, {
    deviceId: header.identity.deviceId, grantId: header.grantId, signature,
  });
  await deleteVaultPartition(key);
}
export async function resumeOpenSessionPreparation(key) {
  const header = await getOfflineVault(key);
  if (!header || header.state !== "PREPARING" || header.accessStyle !== "open-session") {
    throw new Error("This device has no automatic preparation to resume.");
  }
  const { offlineService } = await import("../services/offlineService.js");
  const online = await offlineService.deviceStatus(header.identity.deviceId);
  if (online.ownerUserId !== header.identity.ownerUserId || online.keyThumbprint !== header.keyThumbprint) {
    throw new Error("Sign in to the original account to finish preparation.");
  }
  return unwrapDeviceSession(header, "preparing");
}
export async function resumeOfflinePreparation(key, phrase) {
  const header = await getOfflineVault(key);
  if (!header || header.state !== "PREPARING") throw new Error("This vault is already activated or unavailable. Open its saved workspace.");
  const { offlineService } = await import("../services/offlineService.js");
  const online = await offlineService.deviceStatus(header.identity.deviceId);
  if (online.ownerUserId !== header.identity.ownerUserId || online.keyThumbprint !== header.keyThumbprint) throw new Error("Use the original online account to resume preparation.");
  return unwrapSession(header, phrase, "preparing");
}

function makeSession(initialHeader, secrets, mode, grant) {
  let header = initialHeader;
  let accessMode = mode;
  let clock = grant && mode === "normal" ? createOfflineClock({ ...grant, lastObservedAt: header.lastObservedAt ?? grant.issuedAt }) : null;
  const generation = vaultGeneration();
  const unsubscribe = onVaultLock(() => { secrets = null; unsubscribe(); });
  function unlocked() {
    if (!secrets || generation !== vaultGeneration()) throw new Error("The offline vault is locked.");
    return secrets;
  }
  async function normalAccess() {
    unlocked();
    if (accessMode !== "normal") throw new Error("This vault is open only for online preparation or pending-work sync.");
    const lastObservedAt = clock.observe();
    await vaultTransaction(["vaults"], "readwrite", ({ vaults }, _result, tx) => {
      const request = vaults.get(header.key);
      request.onsuccess = () => {
        const current = request.result;
        if (!current || current.state !== "ACTIVE" || current.grantId !== header.grantId) { tx.abort(); return; }
        const observed = new Date(Math.max(Date.parse(current.lastObservedAt ?? lastObservedAt), Date.parse(lastObservedAt))).toISOString();
        vaults.put({ ...current, lastObservedAt: observed });
      };
    });
    unlocked();
    header = { ...header, lastObservedAt };
    return lastObservedAt;
  }
  return {
    identity: header.identity, partition: header.key,
    get accessStyle() { return header.accessStyle; },
    get role() { return grant?.role ?? header.role; },
    get actionKinds() { return grant?.actions ?? []; },
    get grantId() { return grant?.grantId ?? header.grantId; },
    get claimId() { return grant?.claimId ?? null; },
    get doctorId() { return grant?.doctorId ?? header.doctorId; },
    get queueSessionId() { return grant?.queueSessionId ?? header.queueSessionId; },
    get clinicDate() { return grant?.clinicDate ?? null; },
    get scope() { return grant?.scope ?? null; },
    get signedGrant() { return header.grant; },
    get mode() { return accessMode; },
    get expiresAt() { return header.expiresAt; },
    checkAccess: normalAccess,
    lock() { secrets = null; unsubscribe(); },
    sign(message) { return signOfflineMessage(unlocked().installationKey, message); },
    async preparationIntent(value) {
      unlocked();
      if (accessMode !== "preparing") throw new Error("This vault is already activated.");
      const existing = await vaultGet("records", recordKey(header.key, "preparation-intent"));
      if (existing) return decryptVaultRecord(unlocked().dataKey, header.identity, "preparation-intent", "preparation", existing.envelope);
      if (!value) throw new Error("Choose the clinic and patients again to resume this unfinished preparation.");
      const envelope = await encryptVaultRecord(unlocked().dataKey, header.identity, "preparation-intent", "preparation", value);
      unlocked();
      await vaultTransaction(["records"], "readwrite", ({ records }) => records.add({ key: recordKey(header.key, "preparation-intent"),
        partition: header.key, id: "preparation-intent", type: "preparation", envelope }));
      return value;
    },
    async savePreparedSnapshot(prepared) {
      unlocked();
      if (accessMode !== "preparing") throw new Error("Use a new preparation to refresh the sealed dataset.");
      const expected = { ...prepared.dataset.manifest.identity, ...header.identity };
      if (expected.deviceId !== header.identity.deviceId || expected.ownerUserId !== header.identity.ownerUserId) throw new Error("The snapshot belongs to a different vault.");
      await verifyOfflineSnapshot(prepared.dataset, expected, prepared.manifestHash);
      const envelope = await encryptVaultRecord(unlocked().dataKey, header.identity, "snapshot", "snapshot", prepared.dataset);
      const next = { ...header, preparationId: prepared.preparationId, grantId: prepared.grantId, role: expected.role, doctorId: expected.doctorId,
        queueSessionId: expected.queueSessionId, manifestHash: prepared.manifestHash, issuedAt: prepared.issuedAt, expiresAt: prepared.expiresAt };
      unlocked();
      await vaultTransaction(["records", "vaults"], "readwrite", ({ records, vaults }) => {
        records.add({ key: recordKey(header.key, "snapshot"), partition: header.key, id: "snapshot", type: "snapshot", envelope });
        vaults.put(next);
      });
      header = next;
      const saved = await vaultGet("records", recordKey(header.key, "snapshot"));
      await verifyOfflineSnapshot(await decryptVaultRecord(unlocked().dataKey, header.identity, "snapshot", "snapshot", saved.envelope), expected, prepared.manifestHash);
    },
    async activate(result, escrowAcknowledgement) {
      unlocked();
      if (accessMode !== "preparing" || !header.manifestHash || escrowAcknowledgement.vaultId !== header.identity.vaultId
          || result.requiresLocalGrantSave !== true) throw new Error("The complete snapshot and recovery acknowledgement are required.");
      const verified = await verifyOfflineGrant(result.grant, header.trustedKeys, grantExpected(header));
      if (verified.preparationId !== header.preparationId || verified.grantId !== header.grantId) throw new Error("The activated grant belongs to another preparation.");
      const savedSnapshot = await vaultGet("records", recordKey(header.key, "snapshot"));
      if (!savedSnapshot?.envelope) throw new Error("The verified snapshot is missing from this device. Prepare again before activation.");
      const snapshot = await decryptVaultRecord(unlocked().dataKey, header.identity, "snapshot", "snapshot", savedSnapshot.envelope);
      await verifyOfflineSnapshot(snapshot, { preparationId: header.preparationId, grantId: header.grantId,
        deviceId: header.identity.deviceId, ownerUserId: header.identity.ownerUserId, doctorId: header.doctorId,
        queueSessionId: header.queueSessionId, clinicDate: verified.clinicDate, role: header.role }, header.manifestHash);
      unlocked();
      const next = { ...header, state: "ACTIVE", grant: result.grant, recoveryEnvelopeId: escrowAcknowledgement.recoveryEnvelopeId, lastObservedAt: verified.issuedAt };
      await vaultTransaction(["vaults"], "readwrite", ({ vaults }) => vaults.put(next));
      unlocked();
      header = next; accessMode = "normal"; grant = verified;
      clock = createOfflineClock(verified);
      return { readyForOffline: true, expiresAt: verified.expiresAt };
    },
    async snapshot() {
      await normalAccess();
      const record = await vaultGet("records", recordKey(header.key, "snapshot"));
      const value = await decryptVaultRecord(unlocked().dataKey, header.identity, "snapshot", "snapshot", record.envelope);
      await verifyOfflineSnapshot(value, value.manifest.identity, header.manifestHash);
      await normalAccess();
      return value;
    },
    async saveCapture(action, { contentDigest } = {}) {
      await normalAccess();
      if (action?.kind === "queue.history") throw new Error("Queue history must be committed with the local turn and writer lock.");
      if (!action || !uuid.test(action.actionId) || !OFFLINE_ACTIONS[grant.role].includes(action.kind)
          || action.deviceId !== header.identity.deviceId || action.grantId !== grant.grantId || action.formatVersion !== 1
          || !Number.isFinite(Date.parse(action.capturedAt)) || Date.parse(action.capturedAt) < Date.parse(grant.issuedAt)
          || Date.parse(action.capturedAt) >= Date.parse(grant.expiresAt) || Date.parse(action.capturedAt) > Date.now() + 1000
          || new TextEncoder().encode(canonicalJson(action)).byteLength > 65536
          || Object.keys(action).sort().join(",") !== "actionId,capturedAt,deviceId,formatVersion,grantId,kind,payload") throw new Error("Invalid offline capture.");
      const envelope = await encryptVaultRecord(unlocked().dataKey, header.identity, action.actionId, "capture", action);
      const payloadFields = { "patient.registration": ["patient"], "queue.history": ["localConsultationId", "revision", "baseRevision", "baseHistoryHash", "claimId", "doctorId", "clinicDate", "patientId", "appointmentId", "queueEntryId", "baseAppointmentUpdatedAt", "baseQueueUpdatedAt", "provisionalLabel", "events"],
        "diagnosis.draft": ["doctorId", "appointmentId", "baseAppointmentUpdatedAt", "baseDiagnosisHash", "diagnosis"],
        "bill.draft": ["doctorId", "historyActionId", "appointmentId", "snapshot"], "cash.capture": ["doctorId", "billActionId", "existingPaymentId", "billRevision", "snapshot", "amountCollectedCentavos", "method", "collectedAt", "paperReceiptReference"] };
      if (!action.payload || Object.keys(action.payload).some((field) => !payloadFields[action.kind].includes(field))) throw new Error("Unsupported capture payload fields.");
      const dependencies = offlineActionDependencies(action);
      const digest = contentDigest ?? await offlineActionDigest(action);
      if (!/^[0-9a-f]{64}$/.test(digest) || digest !== await offlineActionDigest(action)) throw new Error("The offline action digest does not match its saved facts.");
      const binding = action.kind === "bill.draft"
        ? `bill-draft:${action.payload.historyActionId || action.payload.appointmentId}`
        : action.kind === "cash.capture"
          ? `cash-capture:${action.payload.billActionId || action.payload.existingPaymentId}` : null;
      if (binding && !uuid.test(binding.split(":")[1] ?? "")) throw new Error("The financial capture needs a saved bill or visit reference.");
      const state = await encryptVaultRecord(unlocked().dataKey, header.identity, action.actionId, "state", {
        state: "LOCAL", dependencies, contentDigest: digest, attempts: 0, nextAttemptAt: null,
      });
      unlocked();
      await vaultTransaction(["records", "states"], "readwrite", ({ records, states }) => {
        const key = recordKey(header.key, action.actionId);
        records.add({ key, partition: header.key, id: action.actionId, type: "capture", envelope });
        states.add({ key, partition: header.key, id: action.actionId, envelope: state });
        if (binding) records.add({ key: recordKey(header.key, binding), partition: header.key,
          id: binding, type: "capture-binding", actionId: action.actionId });
      });
      unlocked();
      return { actionId: action.actionId, state: "LOCAL", saved: true };
    },
    async readQueueState() {
      await normalAccess();
      if (grant?.role !== "DOCTOR_SECRETARY" || !grant.claimId) throw new Error("The secretary queue is not prepared on this device.");
      const id = `queue-state:${grant.claimId}`;
      const record = await vaultGet("records", recordKey(header.key, id));
      if (!record) return null;
      if (record.type !== "queue-state") throw new Error("The saved local queue has an incompatible format.");
      const state = await decryptVaultRecord(unlocked().dataKey, header.identity, id, "queue-state", record.envelope);
      if (state.v !== 1 || state.revision !== record.queueRevision || state.claimId !== grant.claimId
          || state.ownerUserId !== header.identity.ownerUserId
          || state.deviceId !== header.identity.deviceId || state.doctorId !== grant.doctorId
          || state.queueSessionId !== grant.queueSessionId || state.clinicDate !== grant.clinicDate) {
        throw new Error("The saved local queue does not match this prepared clinic. Its encrypted work has been preserved.");
      }
      unlocked();
      return state;
    },
    async commitQueueCapture(action, nextQueueState, expectedRevision, writer, { contentDigest } = {}) {
      await normalAccess();
      if (grant?.role !== "DOCTOR_SECRETARY" || !grant.claimId || !grant.actions.includes("queue.history")
          || action?.kind !== "queue.history" || !uuid.test(action.actionId ?? "")
          || action.deviceId !== header.identity.deviceId || action.grantId !== grant.grantId
          || action.formatVersion !== 1 || action.payload?.claimId !== grant.claimId
          || action.payload?.doctorId !== grant.doctorId || action.payload?.clinicDate !== grant.clinicDate
          || !Number.isInteger(expectedRevision) || expectedRevision < 0
          || nextQueueState?.revision !== expectedRevision + 1 || nextQueueState.claimId !== grant.claimId
          || nextQueueState.ownerUserId !== header.identity.ownerUserId
          || nextQueueState.deviceId !== header.identity.deviceId || nextQueueState.doctorId !== grant.doctorId
          || nextQueueState.queueSessionId !== grant.queueSessionId || nextQueueState.clinicDate !== grant.clinicDate
          || !Number.isFinite(Date.parse(action.capturedAt)) || Date.parse(action.capturedAt) < Date.parse(grant.issuedAt)
          || Date.parse(action.capturedAt) >= Date.parse(grant.expiresAt) || Date.parse(action.capturedAt) > Date.now() + 1000
          || new TextEncoder().encode(canonicalJson(action)).byteLength > 65536) {
        throw new Error("Invalid local queue capture or expired authority.");
      }
      const digest = await offlineActionDigest(action);
      if (digest !== contentDigest) throw new Error("The local queue capture digest does not match its saved facts.");
      const queueId = `queue-state:${grant.claimId}`;
      const queueKey = recordKey(header.key, queueId);
      const writerKey = `offline-queue-writer:${header.key}:${grant.claimId}`;
      if (!writer || writer.key !== writerKey || writer.partition !== header.key || writer.claimId !== grant.claimId || !writer.owner) {
        throw new Error("This tab does not hold the local queue writer lock.");
      }
      const [captureEnvelope, stateEnvelope, queueEnvelope] = await Promise.all([
        encryptVaultRecord(unlocked().dataKey, header.identity, action.actionId, "capture", action),
        encryptVaultRecord(unlocked().dataKey, header.identity, action.actionId, "state", {
          state: "LOCAL", dependencies: [], contentDigest: digest, attempts: 0, nextAttemptAt: null,
        }),
        encryptVaultRecord(unlocked().dataKey, header.identity, queueId, "queue-state", nextQueueState),
      ]);
      unlocked();
      await normalAccess();
      await vaultTransaction(["probes", "records", "states"], "readwrite", ({ probes, records, states }, _result, tx) => {
        const owner = probes.get(writerKey);
        owner.onsuccess = () => {
          if (owner.result?.owner !== writer.owner || owner.result.expiresAt <= Date.now()) { tx.abort(); return; }
          const prior = records.get(queueKey);
          prior.onsuccess = () => {
            if ((prior.result?.queueRevision ?? 0) !== expectedRevision || (prior.result && prior.result.type !== "queue-state")) { tx.abort(); return; }
            const captureKey = recordKey(header.key, action.actionId);
            records.add({ key: captureKey, partition: header.key, id: action.actionId, type: "capture", envelope: captureEnvelope });
            states.add({ key: captureKey, partition: header.key, id: action.actionId, envelope: stateEnvelope });
            records.put({ key: queueKey, partition: header.key, id: queueId, type: "queue-state",
              queueRevision: nextQueueState.revision, envelope: queueEnvelope });
          };
        };
      });
      unlocked();
      return { actionId: action.actionId, saved: true };
    },
    async pending() {
      if (accessMode === "normal") await normalAccess(); else unlocked();
      if (!["normal", "drain"].includes(accessMode)) throw new Error("This preparation cannot read pending work.");
      const records = await vaultRows("records", header.key);
      const captures = [];
      for (const record of records.filter((r) => r.type === "capture")) {
        captures.push(await decryptVaultRecord(unlocked().dataKey, header.identity, record.id, "capture", record.envelope));
      }
      unlocked(); return captures;
    },
    async syncRecords() {
      if (accessMode === "normal") await normalAccess(); else unlocked();
      if (!["normal", "drain"].includes(accessMode)) throw new Error("This preparation cannot read pending work.");
      const [records, states, acknowledgements] = await Promise.all([
        vaultRows("records", header.key), vaultRows("states", header.key), vaultRows("acknowledgements", header.key),
      ]);
      const stateById = new Map(states.map((record) => [record.id, record]));
      const acknowledgementById = new Map(acknowledgements.map((record) => [record.id, record]));
      const captures = [];
      for (const record of records.filter((row) => row.type === "capture")) {
        const action = await decryptVaultRecord(unlocked().dataKey, header.identity, record.id, "capture", record.envelope);
        if (action.actionId !== record.id || action.deviceId !== header.identity.deviceId || action.grantId !== (grant?.grantId ?? header.grantId)) {
          throw new Error("A saved offline action no longer matches this device. Its encrypted copy has been preserved.");
        }
        const savedState = stateById.has(record.id)
          ? await decryptVaultRecord(unlocked().dataKey, header.identity, record.id, "state", stateById.get(record.id).envelope)
          : { state: "LOCAL", dependencies: offlineActionDependencies(action), attempts: 0, nextAttemptAt: null };
        const digest = await offlineActionDigest(action);
        if (savedState.contentDigest && savedState.contentDigest !== digest) throw new Error("A saved offline action failed its integrity check. Its encrypted copy has been preserved.");
        const acknowledgementRecord = acknowledgementById.get(record.id);
        const acknowledgement = acknowledgementRecord
          ? await decryptVaultRecord(unlocked().dataKey, header.identity, record.id, "acknowledgement", acknowledgementRecord.envelope)
          : null;
        if (acknowledgement && (acknowledgement.actionId !== action.actionId || acknowledgement.deviceId !== action.deviceId
            || acknowledgement.grantId !== action.grantId || acknowledgement.payloadHash !== await offlinePayloadDigest(action.payload)
            || acknowledgement.terminal !== ["APPLIED", "RESOLVED"].includes(acknowledgement.state)
            || !["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"].includes(acknowledgement.state))) {
          throw new Error("A saved server receipt does not match its offline action. Its encrypted copy has been preserved.");
        }
        captures.push({ action, acknowledgement, dependencies: offlineActionDependencies(action), sync: {
          ...savedState, contentDigest: digest,
        } });
      }
      unlocked();
      return captures;
    },
    async saveSyncProgress(actionId, { acknowledgement, ...progress } = {}) {
      unlocked();
      if (!uuid.test(actionId)) throw new Error("Invalid offline action identity.");
      const key = recordKey(header.key, actionId);
      const [capture, priorState, priorAcknowledgement] = await Promise.all([
        vaultGet("records", key), vaultGet("states", key), vaultGet("acknowledgements", key),
      ]);
      if (!capture || capture.type !== "capture") throw new Error("The original offline action is unavailable. Saved work has been preserved.");
      const action = await decryptVaultRecord(unlocked().dataKey, header.identity, actionId, "capture", capture.envelope);
      const previous = priorState?.envelope
        ? await decryptVaultRecord(unlocked().dataKey, header.identity, actionId, "state", priorState.envelope)
        : { state: "LOCAL", dependencies: offlineActionDependencies(action), attempts: 0, nextAttemptAt: null };
      const currentAcknowledgement = priorAcknowledgement?.envelope
        ? await decryptVaultRecord(unlocked().dataKey, header.identity, actionId, "acknowledgement", priorAcknowledgement.envelope)
        : null;
      const nextAcknowledgement = acknowledgement ?? currentAcknowledgement;
      if (acknowledgement && (acknowledgement.actionId !== actionId || acknowledgement.deviceId !== action.deviceId
          || acknowledgement.grantId !== action.grantId || acknowledgement.payloadHash !== await offlinePayloadDigest(action.payload)
          || acknowledgement.terminal !== ["APPLIED", "RESOLVED"].includes(acknowledgement.state)
          || !["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"].includes(acknowledgement.state))) {
        throw new Error("The server receipt does not match this saved offline action.");
      }
      const nextState = { ...previous, ...progress, state: nextAcknowledgement?.state ?? "LOCAL",
        dependencies: offlineActionDependencies(action), contentDigest: await offlineActionDigest(action) };
      const stateEnvelope = await encryptVaultRecord(unlocked().dataKey, header.identity, actionId, "state", nextState);
      const acknowledgementEnvelope = acknowledgement
        ? await encryptVaultRecord(unlocked().dataKey, header.identity, actionId, "acknowledgement", acknowledgement)
        : null;
      unlocked();
      await vaultTransaction(acknowledgementEnvelope ? ["states", "acknowledgements"] : ["states"], "readwrite", (stores) => {
        stores.states.put({ key, partition: header.key, id: actionId, envelope: stateEnvelope });
        if (acknowledgementEnvelope) stores.acknowledgements.put({ key, partition: header.key, id: actionId, envelope: acknowledgementEnvelope });
      });
      unlocked();
    },
    async acknowledge(actionId, acknowledgement) {
      await this.saveSyncProgress(actionId, { acknowledgement });
      // Even terminal acknowledgements do not delete payloads here. The sync
      // and reconciliation phases own deliberate, durable payload cleanup.
    },
  };
}

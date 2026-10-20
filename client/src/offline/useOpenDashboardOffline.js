import { useCallback, useEffect, useRef, useState } from "react";
import { getSensitiveActionError } from "../hooks/useReverifiedAction.js";
import { offlineService } from "../services/offlineService.js";
import { prepareOfflineDevice } from "./prepareOfflineDevice.js";
import { runOfflineSync } from "./offlineSyncEngine.js";
import { base64url, randomBytes } from "./vaultCrypto.js";
import { abandonOpenSessionVault, listOfflineVaults, unlockOpenSessionVault, unlockOpenSessionVaultForDrain } from "./vault.js";
import { checkVaultReadiness, deleteVaultPartition } from "./vaultDatabase.js";
import { onVaultLock } from "./vaultLock.js";
import { automaticPreparationSelection, mustStartFreshOfflinePreparation, offlinePreparationFailureStatus, selectedSecretaryPatientIds } from "./automaticPreparationSelection.js";

const supportedRoles = new Set(["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]);
const presenceChannel = "eopd-open-dashboard-session-v1";
const receivedStates = new Set(["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"]);

// Older preparations use this phrase; new open-dashboard vaults additionally
// seal their key to a non-extractable device credential for automatic reopen.
function newMemoryPhrase() {
  return base64url(randomBytes(32));
}

function otherTabIsUsingSession(ownerId, tabId) {
  if (typeof BroadcastChannel === "undefined") return Promise.resolve(true);
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(presenceChannel);
    const nonce = crypto.randomUUID();
    let settled = false;
    const finish = (found) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.close();
      resolve(found);
    };
    channel.onmessage = (event) => {
      if (event.data?.type === "alive" && event.data.nonce === nonce
          && event.data.ownerId === ownerId && event.data.tabId !== tabId) finish(true);
    };
    const timer = setTimeout(() => finish(false), 400);
    channel.postMessage({ type: "probe", nonce, ownerId, tabId });
  });
}

export function useOpenDashboardOffline(user, reachability) {
  const [state, setState] = useState({ status: "checking", detail: "", session: null, snapshot: null });
  const sessionRef = useRef(null);
  const preparationRef = useRef({ key: null, phrase: null, selectionKey: null });
  const recoveredRef = useRef(new Set());
  const tabIdRef = useRef(crypto.randomUUID());
  const runningRef = useRef(false);
  const generationRef = useRef(0);
  const ownerId = user?.id;
  const role = user?.role;
  const verified = user?.mfa?.accessBlocked === false && user?.mfa?.sessionVerified === true;

  const prepare = async (selection) => prepareOfflineDevice({
    ownerUserId: ownerId,
    phrase: preparationRef.current.phrase,
    resumeKey: preparationRef.current.key,
    selection,
    keepOpen: true,
    accessStyle: "open-session",
    onVaultSaved: (key) => { preparationRef.current.key = key; },
    onProgress: (detail) => setState((current) => ({ ...current, status: "preparing", detail })),
  });
  const prepareRef = useRef(prepare);
  prepareRef.current = prepare;

  const start = useCallback(async (patientIds = null) => {
    if (!ownerId || !supportedRoles.has(role) || !reachability.reachable || !verified
        || runningRef.current || sessionRef.current) return;
    runningRef.current = true;
    const generation = generationRef.current;
    setState((current) => ({ ...current, status: "preparing", detail: "Preparing this open dashboard for today's clinic…" }));
    try {
      const selectedIds = role === "DOCTOR_SECRETARY" && patientIds !== null
        ? selectedSecretaryPatientIds(patientIds) : null;
      const oldVaults = (await listOfflineVaults()).filter((row) =>
        row.accessStyle === "open-session" && row.identity?.ownerUserId === ownerId);
      if (oldVaults.length && await otherTabIsUsingSession(ownerId, tabIdRef.current)) {
        throw new Error("Another e-OPD tab is using this clinic session. Close the other tab before opening it here.");
      }
      for (const old of oldVaults.sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""))) {
        if (recoveredRef.current.has(old.key)) continue;
        if (!old.autoWrapper) {
          // The user elected to discard pre-upgrade sessions. The server must
          // first revoke their authority and release an empty queue claim.
          if (old.grantId) await abandonOpenSessionVault(old.key);
          else await deleteVaultPartition(old.key);
          recoveredRef.current.add(old.key);
          continue;
        }
        if (old.state !== "ACTIVE" || old.role !== role) continue;
        if (old.expiresAt && Date.parse(old.expiresAt) > Date.now()) {
          const session = await unlockOpenSessionVault(old.key);
          try {
            const snapshot = await session.snapshot();
            if (generation !== generationRef.current) { session.lock(); return; }
            sessionRef.current = session;
            setState({ status: "ready", detail: "", session, snapshot });
            return;
          } catch (error) { session.lock(); throw error; }
        }
        const drain = await unlockOpenSessionVaultForDrain(old.key);
        try {
          const result = await runOfflineSync({ session: drain, onlineUser: user });
          if (!result.records.every((row) => receivedStates.has(row.acknowledgement?.state))) {
            throw new Error("Saved actions have not all reached the server. Keep this device connected and try again.");
          }
          if (!result.records.length) {
            await abandonOpenSessionVault(old.key);
          }
        } finally { drain.lock(); }
        recoveredRef.current.add(old.key);
      }

      const policy = await offlineService.policy();
      if (!policy.preparationAvailable) throw new Error("The clinic has not enabled offline preparation on the server.");

      const options = await offlineService.preparationOptions();
      if (options.role !== role) throw new Error("Your clinic role changed. Sign in again before preparing offline work.");
      if (role === "DOCTOR_SECRETARY" && !options.windows?.length) {
        throw new Error("No clinic window is available today. Open the clinic schedule online before the outage.");
      }
      if (role === "DOCTOR_SECRETARY" && !options.queueSessionId && options.windows?.length) {
        await checkVaultReadiness();
      }
      const selection = await automaticPreparationSelection(options, (clinicWindowId) =>
        offlineService.ensurePreparationQueueSession(clinicWindowId));
      if (selectedIds) selection.patientIds = selectedIds;
      // A PREPARING vault keeps its first encrypted intent. If the clinic day,
      // window, queue or patient list changed, a new vault must be created;
      // resuming the old key would silently ignore the fresh choice.
      const selectionKey = JSON.stringify({ clinicDate: options.clinicDate, ...selection });
      if (preparationRef.current.key && preparationRef.current.selectionKey !== selectionKey) {
        preparationRef.current = { key: null, phrase: null, selectionKey: null };
      }
      preparationRef.current.selectionKey = selectionKey;
      if (!preparationRef.current.phrase) preparationRef.current.phrase = newMemoryPhrase();
      const result = await prepareRef.current(selection);
      if (generation !== generationRef.current) { result.session.lock(); return; }
      sessionRef.current = result.session;
      setState({ status: "ready", detail: "", session: result.session, snapshot: result.snapshot,
        persistenceVerified: result.persistenceVerified });
    } catch (error) {
      if (generation === generationRef.current) {
        if (mustStartFreshOfflinePreparation(error)) {
          preparationRef.current = { key: null, phrase: null, selectionKey: null };
        }
        const status = offlinePreparationFailureStatus(error, role);
        setState({ status, detail: status === "selection-required"
          ? "The patient directory exceeds this device's offline limit. Select up to 100 expected existing patients online instead."
          : getSensitiveActionError(error), session: null, snapshot: null });
      }
    } finally { runningRef.current = false; }
  }, [ownerId, role, reachability.reachable, verified, user]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return undefined;
    const channel = new BroadcastChannel(presenceChannel);
    channel.onmessage = (event) => {
      const probe = event.data;
      if (probe?.type === "probe" && probe.ownerId === ownerId && probe.tabId !== tabIdRef.current
          && sessionRef.current?.identity.ownerUserId === ownerId) {
        channel.postMessage({ type: "alive", nonce: probe.nonce, ownerId, tabId: tabIdRef.current });
      }
    };
    return () => channel.close();
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId || !supportedRoles.has(role) || !reachability.reachable || !verified || state.status !== "checking") return undefined;
    const timer = window.setTimeout(() => { void start(); }, 0);
    return () => clearTimeout(timer);
  }, [ownerId, role, reachability.reachable, verified, state.status, start]);

  useEffect(() => {
    const session = state.session;
    if (!session) return undefined;
    const lock = () => {
      if (sessionRef.current !== session) return;
      session.lock();
      sessionRef.current = null;
      preparationRef.current = { key: null, phrase: null, selectionKey: null };
      setState({ status: "expired", detail: "Offline clinic access ended. Reconnect for online work; saved actions remain encrypted on this device.", session: null, snapshot: null });
    };
    const timer = window.setInterval(() => { session.checkAccess().catch(lock); }, 15_000);
    const expiry = window.setTimeout(lock, Math.max(0, Math.min(2_147_483_647, Date.parse(session.expiresAt) - Date.now())));
    const unsubscribe = onVaultLock(lock);
    window.addEventListener("pagehide", lock);
    return () => { clearInterval(timer); clearTimeout(expiry); unsubscribe(); window.removeEventListener("pagehide", lock); };
  }, [state.session]);

  useEffect(() => () => {
    generationRef.current += 1;
    sessionRef.current?.lock();
    sessionRef.current = null;
    preparationRef.current = { key: null, phrase: null, selectionKey: null };
  }, []);

  const ownedSession = state.session?.identity.ownerUserId === ownerId && state.session?.role === role ? state.session : null;
  return { ...state, status: state.status === "ready" && !ownedSession ? "checking" : state.status,
    session: ownedSession, snapshot: ownedSession ? state.snapshot : null,
    retry: () => setState({ status: "checking", detail: "", session: null, snapshot: null }),
    prepareSelected: (patientIds) => start(patientIds) };
}

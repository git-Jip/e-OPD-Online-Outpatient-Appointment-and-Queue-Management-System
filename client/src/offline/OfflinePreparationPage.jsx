import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { offlineService } from "../services/offlineService.js";
import { getSensitiveActionError, useReverifiedAction } from "../hooks/useReverifiedAction.js";
import { searchSecretaryWalkInPatients } from "../services/doctorModuleService.js";
import { prepareOfflineDevice } from "./prepareOfflineDevice.js";
import { getOfflineVault, unlockVaultForDrain } from "./vault.js";
import { recoverOfflineVault } from "./recoverOfflineVault.js";
import { runOfflineSync } from "./offlineSyncEngine.js";
import { OfflineReviewWorkspace } from "./OfflineReviewWorkspace.jsx";
import { useOpenDashboardOfflineContext } from "./openDashboardOfflineContext.js";
import { getRoleDashboardPath } from "../utils/auth.js";

export function OfflinePreparationPage() {
  const [query] = useSearchParams();
  if (!query.has("drain") && !query.has("resume") && query.get("legacy") !== "1") {
    return <AutomaticOfflinePreparationPage />;
  }
  return <LegacyOfflinePreparationPage />;
}

function AutomaticOfflinePreparationPage() {
  const { user } = useAuth();
  const { offline, offlineNow, apiReachability } = useOpenDashboardOfflineContext();
  return <section className="max-w-2xl space-y-5">
    <h1 className="text-2xl font-semibold">Offline clinic access</h1>
    <p className="text-sm text-ink-soft">{user?.role === "DOCTOR_SECRETARY"
      ? "This dashboard prepares active existing patients while connected. If the patient list exceeds this device's offline limit, select expected patients instead. This device reopens the saved clinic window automatically."
      : "Open your dashboard while connected and wait for “Offline ready.” This device reopens the saved clinic window automatically during an outage."}</p>
    <p role="status" className="rounded-xl border border-hairline bg-white p-4 text-sm">
      {offline.status === "ready" ? `Ready until ${new Date(offline.session.expiresAt).toLocaleString()}.` :
        offline.detail || "Checking this device and clinic access…"}
      {offline.status === "ready" && offline.persistenceVerified === false &&
        <span className="mt-2 block text-pending-800">Browser storage is best effort. Unsynced work can be lost if the browser clears site data. Keep this app open and confirm sync after reconnecting.</span>}
    </p>
    {user?.role === "DOCTOR_SECRETARY" && offline.status === "selection-required" && <SecretaryPatientPreparation
      offline={offline} connected={apiReachability.reachable && !offlineNow} />}
    <div className="flex flex-wrap gap-4 text-sm font-semibold text-brand-800">
      <Link to={getRoleDashboardPath(user?.role)} className="underline">Open dashboard</Link>
      {["unavailable", "queue-held", "expired"].includes(offline.status) && <button type="button" onClick={offline.retry} className="underline">Try again</button>}
      <Link to="/offline/review" className="underline">Review server-received work</Link>
    </div>
    <p className="text-xs text-ink-soft">If you used the earlier passphrase-based workspace, <Link to="/offline/prepare?legacy=1" className="underline">open its preparation page</Link>.</p>
  </section>;
}

export function SecretaryPatientPreparation({ offline, connected }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(null);
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (!connected) {
      requestRef.current?.abort();
      setResults([]);
      setSearching(false);
    }
  }, [connected]);

  async function findPatients(event) {
    event.preventDefault();
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setSearching(true); setError(""); setResults([]);
    try {
      const patients = await offlineService.patientCandidates(search.trim(), { signal: controller.signal });
      if (!controller.signal.aborted) setResults(patients);
    } catch (cause) {
      if (!controller.signal.aborted) setError(getSensitiveActionError(cause));
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  return <div className="space-y-4 rounded-xl border border-hairline bg-white p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Choose patients for this secretary device</h2>
    <p className="text-sm text-ink-soft">The patient list is too large for automatic offline preparation. Search and add up to 100 expected existing patients instead. This device will own the assigned doctor&apos;s offline queue; another secretary device cannot run that same queue at the same time.</p>
    <form onSubmit={findPatients} className="flex flex-wrap items-end gap-3">
      <label className="min-w-48 flex-1 text-sm font-semibold">Find an existing patient
        <input type="search" autoComplete="off" value={search} minLength={2} maxLength={100}
          disabled={!connected || offline.status === "preparing"}
          onChange={(event) => { requestRef.current?.abort(); setSearching(false); setSearch(event.target.value); setResults([]); setError(""); }}
          className="mt-2 w-full rounded-lg border border-hairline p-3" placeholder="Name or contact number" />
      </label>
      <button type="submit" disabled={!connected || searching || search.trim().length < 2 || offline.status === "preparing"}
        className="quiet-action rounded-lg px-4 py-3">{searching ? "Searching…" : "Search patients"}</button>
    </form>
    {error && <p role="alert" className="text-sm text-danger-700">{error}</p>}
    {results.length > 0 && <ul aria-label="Matching active patients" className="divide-y divide-hairline rounded-lg border border-hairline">
      {results.map((patient) => <li key={patient.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        <span>{patient.name} · born {String(patient.dateOfBirth).slice(0, 10)} · contact …{patient.contactNumberSuffix}</span>
        <button type="button" disabled={selected.some((row) => row.id === patient.id) || selected.length >= 100 || !connected}
          onClick={() => setSelected((rows) => [...rows, patient])} className="font-semibold text-brand-800 underline">
          {selected.some((row) => row.id === patient.id) ? "Added" : "Add patient"}
        </button>
      </li>)}
    </ul>}
    <p className="text-sm font-semibold">{selected.length} of 100 patients selected</p>
    {selected.length > 0 && <ul aria-label="Selected offline patients" className="divide-y divide-hairline rounded-lg border border-hairline">
      {selected.map((patient) => <li key={patient.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        <span>{patient.name} · born {String(patient.dateOfBirth).slice(0, 10)} · contact …{patient.contactNumberSuffix}</span>
        <button type="button" disabled={offline.status === "preparing"} onClick={() => setSelected((rows) => rows.filter((row) => row.id !== patient.id))}
          className="font-semibold text-danger-700 underline">Remove</button>
      </li>)}
    </ul>}
    <button type="button" className="primary-action rounded-lg px-5 py-3"
      disabled={!connected || selected.length === 0 || ["checking", "preparing", "recoverable", "queue-held"].includes(offline.status)}
      onClick={() => { setError(""); void offline.prepareSelected(selected.map((patient) => patient.id)); }}>
      Prepare selected patients for offline work
    </button>
    {!connected && <p className="text-sm text-pending-800">Reconnect to the clinic before searching or preparing patients.</p>}
  </div>;
}

function LegacyOfflinePreparationPage() {
  const { user } = useAuth();
  const [query, setQuery] = useSearchParams();
  const [options, setOptions] = useState(null);
  const [windowId, setWindowId] = useState("");
  const [phrase, setPhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const drainKey = query.get("drain");
  const resumeKey = query.get("resume");
  const selectionReady = Boolean(options)
    && (options.role === "OPD_STAFF" || Boolean(windowId))
    && (options.role !== "DOCTOR_SECRETARY" || Boolean(options.queueSessionId));
  const openPending = useReverifiedAction(unlockVaultForDrain);
  const recover = useReverifiedAction(recoverOfflineVault);
  useEffect(() => {
    let active = true;
    if (!drainKey) offlineService.preparationOptions().then((value) => { if (active) { setOptions(value); setWindowId(value.windows[0]?.id ?? ""); } }).catch((e) => { if (active) setError(getSensitiveActionError(e)); });
    return () => { active = false; };
  }, [drainKey]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (drainKey) {
        const header = await getOfflineVault(drainKey);
        if (!header) throw new Error("No offline vault remains on this device. Work that never reached the server cannot be recovered here. Compare paper records with server-received work below before repeating a clinic action or collecting cash again.");
        if (header.identity.ownerUserId !== user.id) throw new Error("Sign in to the original account for this vault.");
        if (recovering) {
          if (phrase !== confirmation) throw new Error("The two new passphrases must match.");
          await recover(drainKey, phrase);
          setRecovering(false);
          try {
            const session = await openPending(drainKey, phrase);
            try {
              const result = await runOfflineSync({ session, onlineUser: user });
              setMessage(`Offline passphrase replaced for the original account. ${result.counts?.pending ?? 0} saved action(s) remain pending; review them below. Expired clinic access was not renewed.`);
            } finally { session.lock(); }
          } catch {
            setMessage("Offline passphrase replaced. Saved work is preserved. Reopen it with the new passphrase to resume sync.");
          }
        } else {
          const session = await openPending(drainKey, phrase);
          try {
            const result = await runOfflineSync({ session, onlineUser: user });
            if (result.state === "synced") setMessage(result.counts.synced
              ? `${result.counts.synced} saved action(s) reached a final server state. Their encrypted local copies remain available.`
              : "There are no saved offline actions to sync.");
            else if (result.state === "attention") setMessage("Saved work remains on this device and needs review by the authorized clinic role.");
            else setMessage(`${result.counts?.pending ?? "Some"} saved action(s) remain pending. A server receipt is not the same as a completed clinic action.`);
          }
          finally { session.lock(); }
        }
      } else {
        if (phrase !== confirmation) throw new Error("The two offline passphrases must match.");
        const result = await prepareOfflineDevice({ ownerUserId: user.id, phrase, resumeKey,
          selection: selectionReady ? { clinicWindowId: options.role === "OPD_STAFF" ? null : windowId,
            queueSessionId: options.role === "DOCTOR_SECRETARY" ? options.queueSessionId : null,
            patientIds: selected.map((p) => p.id) } : undefined,
          onProgress: setMessage, onVaultSaved: (key) => setQuery({ resume: key }, { replace: true }) });
        setMessage(`Ready for offline. Access ends ${new Date(result.expiresAt).toLocaleString()}.`); setReady(true);
      }
      setPhrase(""); setConfirmation("");
    } catch (e) { setError(getSensitiveActionError(e)); setMessage(""); }
    finally { setBusy(false); }
  }
  async function findPatients() {
    setError("");
    try { setResults(await searchSecretaryWalkInPatients(search)); } catch (e) { setError(getSensitiveActionError(e)); }
  }
  return <section className="max-w-2xl space-y-5">
    <h1 className="text-2xl font-semibold">{drainKey ? "Open saved work online" : "Prepare this device for offline use"}</h1>
    <p className="text-sm text-ink-soft">Devices work independently while disconnected. Other devices will not see local changes until sync. Use a separate passphrase of 16–128 characters; four unrelated words are easier to remember.</p>
    {!drainKey && !resumeKey && options?.role === "DOCTOR_SECRETARY" && !options.queueSessionId && <p role="alert" className="text-pending-800">Open today&apos;s clinic queue online before preparing this device.</p>}
    {!ready && <form onSubmit={submit} className="space-y-4">
      {!drainKey && options && options.role !== "OPD_STAFF" && <label className="block text-sm font-semibold">Today&apos;s clinic window
        <select required={!resumeKey} value={windowId} onChange={(e) => setWindowId(e.target.value)} className="mt-2 w-full rounded-lg border border-hairline p-3">
          <option value="">Select a clinic window</option>{options.windows.map((w) => <option value={w.id} key={w.id}>{w.startTime}–{w.endTime}</option>)}
        </select></label>}
      {!drainKey && options?.role === "DOCTOR_SECRETARY" && <div className="space-y-2">
        <label className="block text-sm font-semibold">Optional existing patients for walk-ins<input value={search} onChange={(e) => setSearch(e.target.value)} minLength={2} className="mt-2 w-full rounded-lg border border-hairline p-3" /></label>
        <button type="button" onClick={findPatients} disabled={busy || search.trim().length < 2} className="quiet-action rounded-lg px-4 py-2">Search existing patients</button>
        <ul>{results.map((p) => <li key={p.id}><button type="button" disabled={selected.some((s) => s.id === p.id) || selected.length >= 100} onClick={() => setSelected((rows) => [...rows, p])} className="py-2 text-sm text-brand-800 underline">Add {p.name} · born {new Date(p.dateOfBirth).toLocaleDateString()} · contact …{p.contactNumberSuffix}</button></li>)}</ul>
        <ul>{selected.map((p) => <li key={p.id} className="flex flex-wrap gap-3 text-sm">{p.name}<button type="button" onClick={() => setSelected((rows) => rows.filter((s) => s.id !== p.id))} className="text-danger-700 underline">Remove</button></li>)}</ul>
      </div>}
      <label className="block text-sm font-semibold">Offline passphrase<input autoComplete="new-password" type="password" required minLength={16} maxLength={128} value={phrase} onChange={(e) => setPhrase(e.target.value)} disabled={busy} className="mt-2 w-full rounded-lg border border-hairline p-3" /></label>
      {(!drainKey || recovering) && <label className="block text-sm font-semibold">Repeat offline passphrase<input autoComplete="new-password" type="password" required minLength={16} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} disabled={busy} className="mt-2 w-full rounded-lg border border-hairline p-3" /></label>}
      <button type="submit" disabled={busy || (!drainKey && !resumeKey && !selectionReady)} className="primary-action rounded-lg px-5 py-3">{busy ? "Working…" : drainKey ? recovering ? "Verify and replace passphrase" : "Verify and open pending work" : resumeKey ? "Resume preparation" : "Prepare device"}</button>
      {drainKey && <button type="button" disabled={busy} onClick={() => { setRecovering((value) => !value); setPhrase(""); setConfirmation(""); }} className="block text-sm text-brand-800 underline">{recovering ? "Use the known passphrase" : "Forgot the offline passphrase?"}</button>}
    </form>}
    {message && <p role="status" className="rounded-lg bg-pending-50 p-4 text-sm text-pending-800">{message}</p>}
    {error && <p role="alert" className="text-sm text-danger-700">{error}</p>}
    <OfflineReviewWorkspace />
    <a href="/offline" className="block font-semibold text-brand-800 underline">Open saved offline workspace</a>
  </section>;
}

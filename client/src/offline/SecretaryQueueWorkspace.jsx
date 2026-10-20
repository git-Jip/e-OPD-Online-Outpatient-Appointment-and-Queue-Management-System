import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { acquireQueueWriter, renewQueueWriter, releaseQueueWriter } from "./secretary/queueWriter.js";
import { commitLocalQueueAction, createInitialQueueState, orderLocalQueue, selectLocallyFinishedVisits } from "./secretary/localQueue.js";
import { OfflineBillingWorkspace } from "./OfflineBillingWorkspace.jsx";

const localLabel = (turn) => turn.provisionalLabel ?? `Official #${turn.officialNumber}`;
const timestamp = (value) => new Date(value).toLocaleString();

export function SecretaryQueueWorkspace({ session, snapshot, syncRefreshKey, onCaptureSaved, mode = "all" }) {
  const [state, setState] = useState(null);
  const [writer, setWriter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const errorRef = useRef(null);
  const writerRef = useRef(null);
  const stateRef = useRef(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const acceptingCapturesRef = useRef(false);
  const capturesRef = useRef(new Set());
  const patients = useMemo(() => new Map(snapshot.sections.patients.map((patient) => [patient.id, patient])), [snapshot]);
  const rows = useMemo(() => state ? orderLocalQueue(state) : [], [state]);
  const finished = useMemo(() => state ? selectLocallyFinishedVisits(state) : [], [state]);
  const available = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const phoneDigits = query.replace(/\D/g, "");
    return snapshot.sections.patients.filter((patient) =>
      !state?.turns.some((turn) => turn.patientId === patient.id && ["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(turn.status))
      && (patient.name.toLocaleLowerCase().includes(query)
        || (phoneDigits.length >= 4 && patient.contactNumberSuffix === phoneDigits.slice(-4))));
  }, [snapshot, state, search]);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { writerRef.current = writer; }, [writer]);

  const refreshPending = useCallback(async () => {
    const records = await session.syncRecords();
    if (mountedRef.current) setPendingCount(records.filter((record) => record.action.kind === "queue.history"
      && !["APPLIED", "RESOLVED"].includes(record.acknowledgement?.state)).length);
  }, [session]);

  const trackCapture = useCallback((operation) => {
    if (!acceptingCapturesRef.current || !writerRef.current) {
      return Promise.reject(new Error("This local queue page has closed or lost its writer lock."));
    }
    const capture = Promise.resolve().then(operation);
    capturesRef.current.add(capture);
    capture.then(() => capturesRef.current.delete(capture), () => capturesRef.current.delete(capture));
    return capture;
  }, []);

  useEffect(() => {
    let active = true;
    let draining = false;
    let closingWriter = null;
    const inFlightCaptures = capturesRef.current;
    mountedRef.current = true;
    acceptingCapturesRef.current = true;
    let leaseCheckInProgress = true;
    let lastRenewedAt = Date.now();
    async function open() {
      const saved = await session.readQueueState();
      const initial = saved ?? createInitialQueueState(snapshot, session);
      const lease = await acquireQueueWriter(session);
      if (!active) {
        if (lease) await releaseQueueWriter(lease);
        return;
      }
      writerRef.current = lease;
      setState(initial);
      setWriter(lease);
      if (!lease) setNotice("This queue is read-only in this tab. Another tab holds the local writer lock.");
      refreshPending().catch(() => {});
    }
    open().catch(() => { if (active) setError("The prepared local queue could not be opened. Saved work remains on this device."); })
      .finally(() => { leaseCheckInProgress = false; if (active) setLoading(false); });
    const timer = setInterval(async () => {
      if ((!active && !draining) || leaseCheckInProgress) return;
      leaseCheckInProgress = true;
      try {
        const currentWriter = draining ? closingWriter : writerRef.current;
        if (!currentWriter) {
          if (draining) return;
          const next = await acquireQueueWriter(session);
          if (active && next) { writerRef.current = next; setWriter(next); setNotice("This tab now holds the local queue writer lock."); }
          else if (next) await releaseQueueWriter(next);
          return;
        }
        if (Date.now() - lastRenewedAt < 10_000) return;
        await session.checkAccess();
        if (!await renewQueueWriter(currentWriter)) throw new Error("Writer lock lost");
        lastRenewedAt = Date.now();
      } catch {
        if (active && !draining) {
          const lost = writerRef.current;
          writerRef.current = null;
          setWriter(null);
          setError("Offline access or the local queue writer lock was lost. No new turn was saved.");
          releaseQueueWriter(lost).catch(() => {});
        }
      } finally { leaseCheckInProgress = false; }
    }, 1_000);
    return () => {
      active = false;
      mountedRef.current = false;
      acceptingCapturesRef.current = false;
      closingWriter = writerRef.current;
      writerRef.current = null;
      draining = true;
      void Promise.allSettled([...inFlightCaptures])
        .then(() => {
          draining = false;
          clearInterval(timer);
          return releaseQueueWriter(closingWriter);
        }).catch(() => {});
    };
  }, [session, snapshot, refreshPending]);

  useEffect(() => { refreshPending().catch(() => {}); }, [refreshPending, syncRefreshKey]);

  async function save(input) {
    if (!mountedRef.current || busyRef.current || !stateRef.current || !writerRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const lease = writerRef.current;
      const result = await trackCapture(() => commitLocalQueueAction(session, snapshot, lease, input));
      if (!result.unchanged) onCaptureSaved?.();
      if (!mountedRef.current) return;
      if (result.unchanged) {
        setNotice("This local turn was already updated. No duplicate event was saved.");
      } else {
        stateRef.current = result.state;
        setState(result.state);
        if (input.type === "REGISTER") setPatientId("");
        setNotice(input.type === "FINISH"
          ? "Local turn finished. Official completion waits for the doctor's diagnosis and sync."
          : "Local turn saved securely on this device; official queue updates wait for sync.");
        refreshPending().catch(() => {});
      }
    } catch {
      if (!mountedRef.current) return;
      setError("The local queue change was not confirmed. The previous turn remains visible. Check storage, access and this tab's writer lock, then try again.");
      try {
        if (!await renewQueueWriter(writerRef.current)) {
          if (!mountedRef.current) return;
          const lost = writerRef.current;
          writerRef.current = null;
          setWriter(null);
          releaseQueueWriter(lost).catch(() => {});
        }
      } catch { /* The commit failure remains visible and no optimistic turn is shown. */ }
      try {
        const durable = await session.readQueueState();
        if (durable && mountedRef.current) { stateRef.current = durable; setState(durable); }
      } catch { /* Preserve the last confirmed board while access is unavailable. */ }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  if (loading) return <section className="rounded-xl border border-hairline bg-white p-5" aria-busy="true">Opening the prepared local queue…</section>;
  if (!state) return <section className="rounded-xl border border-danger-200 bg-danger-50 p-5" role="alert">{error || "The local queue is unavailable."}</section>;
  const serving = state.turns.some((turn) => turn.status === "SERVING");
  const readOnly = !writer || busy;
  const showRegistration = mode === "all" || mode === "walk-ins";
  const showQueue = mode === "all" || mode === "queue";
  const showBilling = mode === "all" || mode === "payments";
  return <section className="space-y-5 rounded-xl border border-hairline bg-white p-5" aria-labelledby="offline-secretary-queue-title">
    <div>
      <h2 id="offline-secretary-queue-title" className="text-lg font-semibold">{mode === "walk-ins" ? "Existing patient walk-in" : mode === "payments" ? "Payments" : "Secretary local queue"}</h2>
      <p className="mt-2 text-sm text-ink-soft">This device only · Prepared {timestamp(state.snapshotGeneratedAt)} · Access ends {timestamp(session.expiresAt)} · {pendingCount} queue change{pendingCount === 1 ? "" : "s"} pending sync.</p>
      <p className="mt-2 rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">Remote arrivals, cancellations and live changes are unavailable. First-time staff registration drafts cannot enter this electronic queue until official registration syncs. Use a manual handoff between disconnected devices.</p>
      <p className="mt-2 text-sm text-ink-soft">Official numbers shown below came from the preparation snapshot. New arrivals receive separate temporary labels; local completion never means the official consultation is complete.</p>
    </div>
    {error && <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">{notice}</p>}
    {showRegistration && <form onSubmit={(event) => { event.preventDefault(); if (patientId) save({ type: "REGISTER", patientId }); }} className="space-y-3 rounded-lg border border-hairline p-4">
      <h3 className="font-semibold">Add a prepared existing patient</h3>
      <label className="block text-sm font-medium" htmlFor="offline-queue-search">Search patients by name or contact last 4 digits</label>
      <input id="offline-queue-search" className="aesthetic-input w-full" type="search" value={search}
        onChange={(event) => { setSearch(event.target.value); setPatientId(""); }} disabled={!writer} />
      <label className="block text-sm font-medium" htmlFor="offline-queue-patient">Patient</label>
      <select id="offline-queue-patient" className="aesthetic-input w-full" value={patientId}
        onChange={(event) => setPatientId(event.target.value)} disabled={!writer} required>
        <option value="">Choose a prepared patient</option>
        {available.map((patient) => <option key={patient.id} value={patient.id}>{patient.name} · {patient.dateOfBirth}</option>)}
      </select>
      <button type="submit" className="primary-action rounded-lg px-4 py-2" disabled={readOnly || !patientId}>Save temporary queue turn</button>
    </form>}
    {showQueue && <div>
      <h3 className="font-semibold">Local serving order</h3>
      <ul aria-label="Secretary local queue" className="mt-3 space-y-3">{rows.map((turn) => <li key={turn.localConsultationId} className="rounded-lg border border-hairline p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold">{patients.get(turn.patientId)?.name ?? "Prepared patient"}</p>
            <p className="text-sm text-ink-soft">{localLabel(turn)} · Local {turn.status.toLowerCase().replaceAll("_", " ")}{turn.boardPosition ? ` · Position ${turn.boardPosition}` : ""}</p>
            {turn.priorityStatus === "APPROVED" && <p className="text-xs text-pending-800">Verified priority in prepared snapshot</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {["WAITING", "SKIPPED"].includes(turn.status) && <button type="button" className="quiet-action rounded-lg px-3 py-2" disabled={readOnly}
              onClick={() => save({ type: "CALL", localConsultationId: turn.localConsultationId })}>Call</button>}
            {turn.status === "CALLED" && <button type="button" className="primary-action rounded-lg px-3 py-2" disabled={readOnly || serving}
              onClick={() => save({ type: "SERVE", localConsultationId: turn.localConsultationId })}>Serve</button>}
            {["WAITING", "CALLED"].includes(turn.status) && <button type="button" className="quiet-action rounded-lg px-3 py-2" disabled={readOnly}
              onClick={() => save({ type: "SKIP", localConsultationId: turn.localConsultationId })}>Skip</button>}
            {turn.status === "SERVING" && <button type="button" className="primary-action rounded-lg px-3 py-2" disabled={readOnly}
              onClick={() => save({ type: "FINISH", localConsultationId: turn.localConsultationId })}>Complete local turn</button>}
          </div>
        </div>
      </li>)}</ul>
      {!rows.length && <p className="mt-2 text-sm text-ink-soft">No patients in this prepared queue.</p>}
    </div>}
    {showQueue && <p className="text-sm text-ink-soft">{finished.length} locally finished visit{finished.length === 1 ? "" : "s"} available for provisional billing. Official consultation completion still needs the doctor's diagnosis and server reconciliation.</p>}
    {showBilling && <OfflineBillingWorkspace session={session} snapshot={snapshot} queueState={state} writer={writer}
      syncRefreshKey={syncRefreshKey} onCaptureSaved={onCaptureSaved} trackCapture={trackCapture} />}
  </section>;
}

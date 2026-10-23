import { lazy, Suspense, useEffect, useState } from "react";
import { QueueBoard } from "./QueueBoard.jsx";
import { useLocalClinic } from "./useLocalClinic.js";
import { RegistrationDrafts } from "./RegistrationDrafts.jsx";
import { LocalBilling } from "./LocalBilling.jsx";

const OnlineWorkspace = lazy(() => import("./OnlineWorkspace.jsx"));
const emptyDraft = () => ({ patientId: "", scheduleId: "", startTime: "", endTime: "", reasonForVisit: "" });

export default function LocalApplication() {
  const clinic = useLocalClinic();
  const [draftState, setDraftState] = useState({ key: null, value: emptyDraft() });
  const [onlineLoaded, setOnlineLoaded] = useState(false), [explicitOnline, setExplicitOnline] = useState(false);
  const { identity, status, authority, snapshot } = clinic;
  const draftKey = identity ? `${identity.accountId}:${identity.scopeId}:${identity.epoch}` : null;
  const draft = draftState.key === draftKey ? draftState.value : emptyDraft();
  const setDraft = update => setDraftState(previous => {
    const value = previous.key === draftKey ? previous.value : emptyDraft();
    return { key: draftKey, value: typeof update === "function" ? update(value) : update };
  });
  const expired = Boolean(status && Date.now() >= Date.parse(status.expiresAt));
  const local = authority?.state === "LOCAL";
  const syncing = ["SEALED", "RECONCILING", "HANDOVER"].includes(authority?.state) || authority?.desiredState === "RECONCILING";
  const needsReview = Boolean(status?.blockers?.length || authority?.state === "REVIEW");
  const onlineAllowed = !clinic.checking && clinic.online && !local && !syncing && !clinic.pending && (explicitOnline || clinic.accessKnown && !clinic.failed);
  useEffect(() => { if (onlineAllowed) setOnlineLoaded(true); }, [onlineAllowed]);
  const label = clinic.checking ? "Preparing" : expired ? "Expired" : syncing ? "Syncing" : needsReview ? "Needs review"
    : clinic.failed ? "Paused" : local ? "Local clinic" : clinic.online ? "Online" : "Paused";
  const glyph = { Online: "✓", Preparing: "◷", "Local clinic": "●", Paused: "Ⅱ", Syncing: "↻", "Needs review": "!", Expired: "×" }[label];
  const age = status?.checkpointAt ? Math.max(0, Math.floor((Date.now() - Date.parse(status.checkpointAt)) / 60000)) : null;
  const locked = clinic.failed || clinic.checking || expired || syncing || needsReview || !status?.writeReady || !snapshot?.writeReady || Boolean(clinic.pending);
  async function lock() { setDraft(emptyDraft()); setOnlineLoaded(false); setExplicitOnline(false); await clinic.lock(); }

  return <div className="min-h-screen bg-canvas-soft text-ink">
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline bg-white p-5">
        <div>
          <h1 className="text-xl font-semibold">Clinic workspace</h1>
          <p className="mt-1 text-sm" role="status"><span aria-hidden="true">{glyph} </span><span>{label}</span></p>
          {status ? <p className="mt-2 text-sm text-ink-soft">{status.doctorName ? `Dr. ${status.doctorName}` : "Prepared clinic"} · {status.clinicDate}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="quiet-action px-3 py-2 text-sm disabled:opacity-50"
            disabled={clinic.checking || !clinic.online || local || syncing || Boolean(clinic.pending)}
            onClick={() => { setExplicitOnline(true); setOnlineLoaded(true); }}>Online workspace</button>
          <button type="button" className="quiet-action px-3 py-2 text-sm" onClick={() => void lock()}>Lock this device</button>
        </div>
      </header>
      {status ? <p className="text-sm text-ink-soft">Prepared records updated: {Number.isFinite(age) ? `${age} minutes ago` : "awaiting confirmation"} · Pending changes: {status.pendingCount ?? 0} · Warnings: {status.blockers?.length ?? 0}</p> : null}
      {clinic.message ? <p role="status" className="rounded-xl border border-hairline bg-white p-4 text-sm">{clinic.message}</p> : null}
      {clinic.pending ? <button type="button" disabled={clinic.busy} className="primary-action px-4 py-2 text-sm disabled:opacity-50"
        onClick={() => void clinic.checkPending()}>Check pending result</button> : null}
      {!identity && !clinic.checking ? <p className="text-sm text-ink-soft">This device has no confirmed clinic access. Open the online workspace to prepare it while connected.</p> : null}
      {(clinic.failed || expired || syncing || needsReview) && identity ? <p role="status" className="rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm text-pending-900">
        {expired ? "Prepared access has expired. Prepare this device online again." : syncing ? "Clinic changes are being checked before online work resumes. Please wait."
          : needsReview ? "Clinic preparation needs review. Ask the assigned clinic staff before continuing." : "Clinic work is paused until access and the latest queue are confirmed."}
      </p> : null}
      {local && !expired && !syncing && !needsReview && !clinic.failed && snapshot ? <QueueBoard snapshot={snapshot} roleCode={identity?.roleCode}
        onCommand={clinic.onCommand} busy={clinic.busy} disabled={locked} draft={draft} onDraftChange={setDraft} /> : null}
      {local && !expired && !syncing && !needsReview && !clinic.failed && snapshot && identity?.roleCode === "OPD_STAFF" ?
        <RegistrationDrafts snapshot={snapshot} locked={locked || clinic.busy} onCommand={clinic.onCommand} draft={draft} onDraftChange={setDraft} /> : null}
      {local && !expired && !syncing && !needsReview && !clinic.failed && snapshot && identity?.roleCode === "DOCTOR_SECRETARY" ?
        <LocalBilling billing={snapshot.billing} locked={locked || clinic.busy} onCommand={clinic.onCommand} draft={draft} onDraftChange={setDraft} /> : null}
    </div>
    {onlineLoaded ? <div hidden={!onlineAllowed} inert={!onlineAllowed} aria-hidden={!onlineAllowed}>
      <Suspense fallback={<p className="p-5">Opening online workspace…</p>}><OnlineWorkspace onPrepared={clinic.resume} onLocked={lock} /></Suspense>
    </div> : null}
    {syncing && clinic.online && identity ? <section aria-label="Review retained clinic changes" className="mx-auto max-w-6xl px-4 py-5">
      <h2 className="text-lg font-semibold">Review retained clinic changes</h2>
      <p className="mt-1 text-sm text-ink-soft">Current online personnel sign-in and verification are required to review saved work.</p>
      <Suspense fallback={<p className="p-5">Opening clinic review…</p>}>
        <OnlineWorkspace onPrepared={clinic.resume} reviewScope={{ scopeId: identity.scopeId, epoch: String(identity.epoch) }} />
      </Suspense>
    </section> : null}
  </div>;
}

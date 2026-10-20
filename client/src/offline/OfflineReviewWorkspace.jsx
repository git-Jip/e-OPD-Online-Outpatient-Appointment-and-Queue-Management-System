import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { offlineService } from "../services/offlineService.js";
import { getApiError } from "../services/api.js";

const kindName = { "patient.registration": "Patient registration", "queue.history": "Queue history",
  "diagnosis.draft": "Diagnosis draft", "bill.draft": "Consultation bill", "cash.capture": "Cash capture" };
const stateName = { RECEIVED: "Received by server · checks pending", WAITING_DEPENDENCY: "Waiting for related work",
  NEEDS_REVIEW: "Needs attention", APPLIED: "Applied to official records", RESOLVED: "Resolved after review" };
const pesos = (centavos) => `PHP ${(centavos / 100).toFixed(2)}`;
const stamp = (value) => value ? new Date(value).toLocaleString() : "Not yet";
const reason = (code) => code ? code.toLowerCase().replaceAll("_", " ") : "No conflict recorded";

export function OfflineReviewWorkspace() {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [pendingCash, setPendingCash] = useState({ count: 0, amountCentavos: 0 });
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [handoff, setHandoff] = useState(null);
  const identities = useRef(new Map());
  const refresh = useCallback(async () => {
    const page = await offlineService.reviewList({ limit: 25 });
    setItems(page.items); setCursor(page.nextCursor); setPendingCash(page.pendingCash);
  }, []);
  useEffect(() => { let active = true; offlineService.reviewList({ limit: 25 }).then((page) => {
    if (active) { setItems(page.items); setCursor(page.nextCursor); setPendingCash(page.pendingCash); }
  }).catch((cause) => { if (active) setError(getApiError(cause)); }); return () => { active = false; }; }, []);
  async function open(item) {
    setBusy(true); setError(""); setNotice(""); setHandoff(null);
    try { setDetail(await offlineService.reviewDetail(item.deviceId, item.actionId)); }
    catch (cause) { setError(getApiError(cause)); }
    finally { setBusy(false); }
  }
  async function more() {
    if (!cursor) return;
    setBusy(true); setError("");
    try {
      const page = await offlineService.reviewList({ limit: 25, cursor });
      setItems((previous) => [...previous, ...page.items]); setCursor(page.nextCursor);
    } catch (cause) { setError(getApiError(cause)); }
    finally { setBusy(false); }
  }
  async function decide(decision) {
    if (!detail || busy) return;
    const key = `${detail.actionId}:${JSON.stringify(decision)}`;
    if (!identities.current.has(key)) identities.current.set(key, crypto.randomUUID());
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await offlineService.resolveReview(detail.actionId, {
        deviceId: detail.deviceId, resolutionId: identities.current.get(key),
        expectedReceiptUpdatedAt: detail.updatedAt,
        decision,
      });
      setNotice(result.state === "RESOLVED" ? decision.type === "MATCH_VERIFIED_CASH"
        ? "Cash evidence matched an existing verified payment. No second payment was created."
        : decision.type === "KEEP_CURRENT_BILL" ? "Current official bill retained. Review any linked cash separately."
          : decision.type === "KEEP_CURRENT_DIAGNOSIS" ? "Current official diagnosis retained. The offline draft remains preserved as evidence."
            : "Registration decision saved. No visit or queue entry was created." : "Decision pending.");
      setDetail(await offlineService.reviewDetail(detail.deviceId, detail.actionId));
      await refresh();
    } catch (cause) {
      setError(getApiError(cause));
      try { setDetail(await offlineService.reviewDetail(detail.deviceId, detail.actionId)); } catch { /* Preserve the last readable detail. */ }
    } finally { setBusy(false); }
  }
  async function checkHandoff() {
    if (!detail || busy) return;
    setBusy(true); setError(""); setHandoff(null);
    try { setHandoff(await offlineService.queueResumeProposal(detail.deviceId, detail.actionId)); }
    catch (cause) { setError(getApiError(cause)); }
    finally { setBusy(false); }
  }
  async function confirmHandoff() {
    if (!detail || handoff?.state !== "PROPOSAL" || busy) return;
    const key = `${detail.actionId}:${handoff.type}`;
    if (!identities.current.has(key)) identities.current.set(key, crypto.randomUUID());
    setBusy(true); setError("");
    try {
      const result = await offlineService.confirmQueueResume({ deviceId: detail.deviceId, actionId: detail.actionId,
        resumeId: identities.current.get(key), expected: handoff.version,
        decision: handoff.type === "FINISHED_SAME_POINTER" ? "CONFIRM_FINISHED_SAME_POINTER" : "CONFIRM_ACTIVE_HANDOFF" });
      setNotice(`Live handoff recorded. Official queue number: ${result.officialQueueNumber}. Review the current queue before serving another patient. Keep this device's saved work until every item has a final outcome.${result.dependentWorkPending ? " Related bill or cash work is still pending; check this review again." : ""}`);
      setHandoff(null);
      setDetail(await offlineService.reviewDetail(detail.deviceId, detail.actionId));
      await refresh();
    } catch (cause) {
      setError(getApiError(cause)); setHandoff(null);
      try { setDetail(await offlineService.reviewDetail(detail.deviceId, detail.actionId)); } catch { /* Keep prior comparison. */ }
    } finally { setBusy(false); }
  }
  const cash = detail?.kind === "cash.capture" ? detail.original : null;
  const currentPayment = detail?.current?.payment;
  const cashMatchReady = cash && currentPayment?.verified && currentPayment.status === "VERIFIED"
    && currentPayment.method === "CASH" && currentPayment.isPosted && !currentPayment.hasGatewayActivity
    && currentPayment.matchesCapturedBill
    && currentPayment.externalReference?.trim().toLowerCase() === cash.paperReceiptReference.trim().toLowerCase()
    && currentPayment.amountDue === pesos(cash.snapshot.amountDueCentavos).slice(4)
    && currentPayment.amountPaid === pesos(cash.amountCollectedCentavos).slice(4);
  return <section className="space-y-4 rounded-xl border border-hairline bg-white p-4" aria-labelledby="offline-review-title">
    <div>
      <h2 id="offline-review-title" className="text-lg font-semibold">Offline work review</h2>
      <p className="mt-1 text-sm text-ink-soft">Server receipt means evidence was saved. Only “Applied” or “Resolved” is a final outcome. Encrypted device copies remain available.</p>
      <p className="mt-1 text-sm text-pending-800">{pendingCash.count} cash capture{pendingCash.count === 1 ? "" : "s"} totaling {pesos(pendingCash.amountCentavos)} still need application or review. Open each item for its paper reference.</p>
    </div>
    {error && <p role="alert" className="rounded-lg bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-success-50 p-3 text-sm text-success-800">{notice}</p>}
    {items.length === 0 && <p className="text-sm text-ink-soft">No server-received offline work is available to this account.</p>}
    <ul className="space-y-2">{items.map((item) => <li key={item.receiptId} className="rounded-lg border border-hairline p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold">{kindName[item.kind] ?? "Offline action"} · {stateName[item.state]}</p>
          <p className="text-ink-soft">Captured {stamp(item.capturedAt)} · Server received {stamp(item.receivedAt)}</p>
          {item.reasonCode && <p className="text-pending-800">Reason: {reason(item.reasonCode)} · Responsible role: {item.responsibleRole.replaceAll("_", " ")}</p>}</div>
        <button type="button" disabled={busy} onClick={() => open(item)} className="quiet-action rounded-lg px-3 py-2">Compare</button>
      </div>
    </li>)}</ul>
    {cursor && <button type="button" onClick={more} disabled={busy} className="quiet-action rounded-lg px-4 py-2">Load more</button>}
    {detail && <section className="space-y-3 rounded-lg border border-hairline p-4 text-sm" aria-labelledby="offline-review-detail-title">
      <div className="flex items-start justify-between gap-3"><h3 id="offline-review-detail-title" className="font-semibold">{kindName[detail.kind]} · {stateName[detail.state]}</h3>
        <button type="button" onClick={() => setDetail(null)} className="text-brand-800 underline">Close</button></div>
      <p>Action {detail.actionId} · Responsible role {detail.responsibleRole.replaceAll("_", " ")}</p>
      <p>Captured {stamp(detail.capturedAt)} · Received {stamp(detail.receivedAt)} · Applied {stamp(detail.appliedAt)} · Resolved {stamp(detail.resolvedAt)}</p>
      {detail.reasonCode && <p className="rounded-lg bg-pending-50 p-3 text-pending-800">Reason: {reason(detail.reasonCode)}. Compare the original evidence and current server state before acting.</p>}
      {cash && <div className="space-y-1 rounded-lg bg-pending-50 p-3">
        <p className="font-semibold">Original physical cash evidence</p>
        <p>Collected {pesos(cash.amountCollectedCentavos)} · Bill due {pesos(cash.snapshot.amountDueCentavos)} · Paper receipt {cash.paperReceiptReference}</p>
        <p>Device-asserted collection time {stamp(cash.collectedAt)}</p>
        <p>Current payment: {detail.current?.payment ? `${detail.current.payment.status} · due ${detail.current.payment.amountDue} · paid ${detail.current.payment.amountPaid} · revision ${detail.current.payment.billRevision}${detail.current.payment.hasGatewayActivity ? " · gateway activity" : ""}` : "No compatible official payment is linked yet"}</p>
        {currentPayment && <p>Official paper reference: {currentPayment.externalReference ?? "None"} · verified {stamp(currentPayment.verifiedAt)}</p>}
        {detail.state === "NEEDS_REVIEW" && <>
          <p>Keep the paper receipt. The cash remains pending until an exact official cash payment is verified. This screen does not post or refund cash.</p>
          {cashMatchReady && <button type="button" disabled={busy} onClick={() => decide({ type: "MATCH_VERIFIED_CASH",
            paymentId: currentPayment.id, expectedPaymentUpdatedAt: currentPayment.updatedAt })}
          className="primary-action rounded-lg px-3 py-2">Match this verified cash payment</button>}
        </>}
      </div>}
      {detail.kind === "patient.registration" && <div className="space-y-2">
        <p>Original patient: {[detail.original.patient.firstName, detail.original.patient.lastName].filter(Boolean).join(" ")} · born {detail.original.patient.dateOfBirth}</p>
        {detail.state === "NEEDS_REVIEW" && detail.reasonCode === "OFFLINE_REGISTRATION_DUPLICATE" && <>
          <p className="font-semibold">Current possible matches</p>
          {detail.current.candidates.map((candidate) => <div key={candidate.patientId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline p-2">
            <span>{candidate.name} · born {candidate.dateOfBirth} · phone ending {candidate.contactNumberSuffix}</span>
            <button type="button" disabled={busy} onClick={() => decide({ type: "EXISTING_PATIENT", existingPatientId: candidate.patientId })} className="quiet-action rounded-lg px-3 py-2">Use this existing record</button>
          </div>)}
          <button type="button" disabled={busy} onClick={() => decide({ type: "DIFFERENT_PERSON" })} className="quiet-action rounded-lg px-3 py-2">Confirm a different person · create patient record only</button>
        </>}
      </div>}
      {detail.kind === "diagnosis.draft" && <div className="space-y-2"><p>Original diagnosis: {detail.original.diagnosis}</p>
        <p>Current appointment: {detail.current?.status ?? "Unavailable"} · current diagnosis: {detail.current?.diagnosis ?? "None"}</p>
        {detail.state === "NEEDS_REVIEW" && detail.current?.diagnosis?.trim() && <button type="button" disabled={busy}
          onClick={() => decide({ type: "KEEP_CURRENT_DIAGNOSIS", expectedAppointmentUpdatedAt: detail.current.updatedAt })}
          className="quiet-action rounded-lg px-3 py-2">Keep current official diagnosis</button>}
        <Link to="/doctor/queue" className="font-semibold text-brand-800 underline">Open doctor queue for identified post-sync history notes</Link></div>}
      {detail.kind === "queue.history" && <div className="space-y-1"><p>Original local status: {detail.original.events.at(-1)?.type} · Temporary label {detail.original.provisionalLabel ?? "none"}</p>
        <ol className="list-inside list-decimal">{detail.original.events.map((event) => <li key={event.sequence}>{event.type} · {stamp(event.occurredAt)}</li>)}</ol>
        <p>Current visit: {detail.current?.visit?.status ?? "No exact existing visit"} · Official queue number {detail.current?.visit?.queue?.queueNumber ?? "not assigned"}</p>
        {detail.current?.proposal && <p>Live handoff comparison: {detail.current.proposal.state.replaceAll("_", " ")}. Review fresh versions before confirming.</p>}
        {!["APPLIED", "RESOLVED"].includes(detail.state) && <button type="button" disabled={busy} onClick={checkHandoff} className="quiet-action rounded-lg px-3 py-2">Check fresh live handoff</button>}
        {handoff && <div className="space-y-2 rounded-lg border border-pending-300 bg-pending-50 p-3" role="region" aria-label="Live handoff proposal">
          {handoff.state === "PROPOSAL" ? <>
            <p className="font-semibold">{handoff.type === "FINISHED_SAME_POINTER" ? "Finish the exact serving patient" : "Return this turn to the live queue"}</p>
            <p>Local state: {handoff.localStatus} · Current live state: {handoff.canonicalStatus ?? "No official queue entry"} · Current official number: {handoff.officialQueueNumber ?? "assigned on confirmation"}</p>
            <p>Current serving number: {handoff.version.currentlyServingNumber ?? "none"} · Last issued number: {handoff.version.lastIssuedNumber}. If the live queue changes, this proposal expires.</p>
            {handoff.type === "FINISHED_SAME_POINTER" && <p>Current official diagnosis: {handoff.currentDiagnosis ?? "None"} · Doctor&apos;s saved diagnosis to apply: {handoff.proposedDiagnosis}</p>}
            <p>{handoff.consequence}</p>
            <button type="button" disabled={busy} onClick={confirmHandoff} className="primary-action rounded-lg px-3 py-2">Confirm this exact handoff</button>
          </> : <p>No safe handoff is available: {reason(handoff.reasonCode)}. Refresh after resolving the underlying issue.</p>}
        </div>}</div>}
      {detail.kind === "bill.draft" && <div className="space-y-1"><p>Original bill due {pesos(detail.original.snapshot.amountDueCentavos)} · base rate {pesos(detail.original.snapshot.rateAmountCentavos)}</p>
        <p>Current payment: {currentPayment ? `${currentPayment.status} · due ${currentPayment.amountDue} · paid ${currentPayment.amountPaid} · revision ${currentPayment.billRevision}` : "No verified visit bill found"}</p>
        {detail.state === "NEEDS_REVIEW" && currentPayment?.isPosted && <button type="button" disabled={busy}
          onClick={() => decide({ type: "KEEP_CURRENT_BILL", paymentId: currentPayment.id,
            expectedPaymentUpdatedAt: currentPayment.updatedAt })} className="quiet-action rounded-lg px-3 py-2">Keep current official bill</button>}
      </div>}
    </section>}
  </section>;
}

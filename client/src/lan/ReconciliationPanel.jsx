import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "../services/api.js";

const labels = { RETAIN_CANONICAL: "Keep the official record", MATCH_OFFICIAL_CASH: "Match an existing official cash receipt", RETRY_UNCHANGED_CAPTURE: "Recheck this saved item",
  CREATE_DISTINCT_PATIENT: "Register as a distinct patient", CLOSE_WITHOUT_IMPORT: "Keep this as an unimported draft" };
const money = value => `PHP ${value ?? "0.00"}`;
const tasks = { ARRIVE: "Patient arrival", WALK_IN: "Walk-in visit", QUEUE_STATUS: "Queue change", SESSION_STATUS: "Clinic queue status", PRIORITY_REQUEST: "Priority request",
  PRIORITY_REVIEW: "Priority decision", SAVE_DIAGNOSIS: "Doctor diagnosis", COMPLETE_VISIT: "Visit completion", SAVE_BILL: "Consultation bill", RECORD_CASH: "Cash observation", SAVE_REGISTRATION_DRAFT: "Registration draft" };
function Evidence({ detail, current = false }) {
  const record = current ? detail.current : detail.original, c = record?.command ?? {}, financial = record?.financial;
  const patient = detail.patient ?? c.patient, visit = record?.visit, payment = record?.payment;
  return <dl className="space-y-2 text-sm">
    {patient ? <><dt className="font-semibold">Patient</dt><dd>{[patient.firstName, patient.middleName, patient.lastName, patient.suffix].filter(Boolean).join(" ")}</dd>
      <dt>Date of birth</dt><dd>{patient.dateOfBirth}</dd><dt>Contact</dt><dd>{patient.contactNumber}</dd><dt>Address</dt><dd>{patient.addressLine}</dd></> : null}
    {!current && detail.capturedAt ? <><dt>Saved at</dt><dd>{new Date(detail.capturedAt).toLocaleString()}</dd></> : null}
    {c.diagnosis || visit?.diagnosis ? <><dt className="font-semibold">Diagnosis</dt><dd className="whitespace-pre-wrap">{c.diagnosis ?? visit.diagnosis}</dd></> : null}
    {c.reasonForVisit ? <><dt>Reason for visit</dt><dd>{c.reasonForVisit}</dd></> : null}
    {record?.result?.queueNumber ? <><dt>Queue number</dt><dd>{record.result.queueNumber}</dd></> : null}
    {visit?.status || record?.result?.status ? <><dt>Visit status</dt><dd>{(visit?.status ?? record.result.status).toLowerCase().replaceAll("_", " ")}</dd></> : null}
    {financial?.billSnapshot ? <><dt className="font-semibold">Captured charges</dt><dd>{[financial.billSnapshot.base, ...financial.billSnapshot.lineItems].map((line, i) => <div key={i}>{line.label}: {money(line.amount)}</div>)}</dd>
      <dt>Discount</dt><dd>{money(financial.billSnapshot.totalDiscount)}</dd><dt>Amount due</dt><dd>{money(financial.billSnapshot.amountDue)}</dd></> : null}
    {financial?.cash ? <><dt className="font-semibold">Cash observed</dt><dd>{money(financial.cash.amount)}</dd><dt>Paper receipt</dt><dd>{financial.cash.receiptSeries} · {financial.cash.receiptNumber}</dd></> : null}
    {payment ? <><dt className="font-semibold">Official payment</dt><dd>{payment.status.toLowerCase().replaceAll("_", " ")}: {money(payment.amountPaid)} received; {money(payment.amountDue)} due</dd></> : null}
    {!record && !patient ? <dd>No official record is linked to this saved item.</dd> : null}
  </dl>;
}
function ProviderFacts({ value }) {
  const facts = [];
  function collect(node) { if (!node || typeof node !== "object") return; for (const [key, child] of Object.entries(node)) {
    if (child && typeof child === "object") collect(child);
    else if (/amount|currency|status|eventid|paymentid|checkout|revision|paidat/i.test(key)) facts.push([key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " "), String(child ?? "Not recorded")]);
  } }
  collect(value);
  return <dl className="space-y-1 text-sm">{facts.map(([label, text], i) => <div key={i}><dt className="font-semibold capitalize">{label}</dt><dd className="break-all">{text}</dd></div>)}</dl>;
}
export function ReconciliationPanel({ scope, submitReview = api.post, fetchReview = api.get }) {
  const formId = useId();
  const [summary, setSummary] = useState(null), [selected, setSelected] = useState(null), [detail, setDetail] = useState(null);
  const [decision, setDecision] = useState(""), [reason, setReason] = useState(""), [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const generation = useRef(0), inspection = useRef(0), pending = useRef(null);
  const pendingCheckout = selected?.provider && detail?.pendingCheckouts?.find(c => c.id === reference);
  const base = `/clinic-outage/v1/reconciliation/${scope.scopeId}/${scope.epoch}`;
  const refresh = useCallback(async () => { const response = await api.get(base); setSummary(response.data); }, [base]);
  useEffect(() => {
    const token = ++generation.current; let timer, live = true;
    const poll = async () => {
      try { const response = await api.get(base); if (live && generation.current === token) setSummary(response.data); }
      catch { if (live && generation.current === token) setError("Clinic review is unavailable. Sign in and verify your current personnel access, then try again."); }
      finally { if (live && generation.current === token) timer = setTimeout(poll, 4000); }
    };
    void poll(); return () => { live = false; clearTimeout(timer); };
  }, [base]);
  async function inspect(item, provider = false) {
    if (busy || pending.current) return;
    const token = ++inspection.current;
    setError(""); setSelected({ ...item, provider }); setDetail(null); setReason(""); setDecision(""); setReference(""); setConfirmed(false);
    try {
      const registration = item.kind === "LOCAL_REGISTRATION_DRAFT_SAVED";
      const path = registration ? `/clinic-outage/v1/registration-reviews/${item.receiptId}` : `${base}/${provider ? "provider" : "receipt"}/${provider ? item.id : item.receiptId}`;
      const response = await fetchReview(path); if (inspection.current === token) setDetail({ ...response.data, path, registration });
    } catch { if (inspection.current === token) setError("This item could not be opened with your current permissions. It remains unchanged."); }
  }
  async function save() {
    if (busy || !detail || !confirmed || reason.trim().length < 5 || (!selected.provider && !decision) || selected.provider && !reference.trim()) return;
    const body = pending.current?.body ?? { decisionId: crypto.randomUUID(), evidenceHash: detail.evidenceHash, reason: reason.trim(), confirmed: true,
      ...(selected.provider ? { checkoutId: reference.trim(), ...(pendingCheckout ? { reviewPending: true, checkoutHash: pendingCheckout.checkoutHash, externalReviewConfirmed: true } : {}) }
        : detail.registration ? { decision, candidatesHash: detail.candidatesHash } : { decision, currentHash: detail.currentHash }) };
    pending.current ??= { body, path: detail.path };
    setBusy(true); setError("");
    try { await submitReview(pending.current.path, body); pending.current = null; setDetail(null); setSelected(null); await refresh(); }
    catch (error) {
      if ([400, 403, 409, 422].includes(error.response?.status)) { pending.current = null; setError("The review was refused or the evidence changed. Refresh the item and verify your personnel access before deciding again."); }
      else setError("The result is unknown. Use the same review again to check its saved result.");
    } finally { setBusy(false); }
  }
  return <section aria-label="Clinic reconciliation" className="mx-auto my-5 max-w-5xl space-y-4 rounded-2xl border border-hairline bg-white p-5">
    <h2 className="text-xl font-semibold">Check saved clinic work</h2>
    <p>Both clinic workspaces remain paused until required checks and the handover finish.</p>
    {error ? <p role="alert">{error}</p> : null}
    {summary ? <>
      <p role="status">{summary.ready ? "Checks complete. Waiting for the clinic server to confirm handover." : "Saved work still needs synchronization or review."}</p>
      {summary.integrityErrors ? <p role="alert">Saved evidence and official records could not be fully verified. The clinic remains paused for investigation.</p> : null}
      {summary.totalsIncomplete ? <p role="alert">Some cash evidence could not be read. The displayed cash totals are incomplete.</p> : null}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Saved locally", summary.counts.localSaved], ["Uploaded", summary.counts.received], ["Applied", summary.counts.applied],
        ["Resolved", summary.counts.resolved], ["Waiting", summary.counts.waiting], ["Needs review", summary.counts.review], ["Not applied yet", summary.counts.pending]].map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
      {summary.totals.length ? <div className="overflow-x-auto"><h3 className="font-semibold">Cash observations by collector and receipt book</h3>
        <table className="w-full text-left text-sm"><thead><tr>{["Collector", "Receipt book", "Observed", "Applied", "Matched", "Unresolved"].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
          <tbody>{summary.totals.map(row => <tr key={`${row.collectorUserId}:${row.receiptSeries}`}><td className="p-2">{row.collectorName}</td><td className="p-2">{row.receiptSeries}</td>
            {[row.observed, row.applied, row.matched, row.unresolved].map((value, index) => <td key={index} className="p-2 whitespace-nowrap">{money(value)}</td>)}</tr>)}</tbody></table>
        <p className="text-sm">Matched observations refer to an existing receipt and do not add another payment.</p></div> : null}
      <ul className="space-y-2">{summary.items.map(item => <li key={item.receiptId} className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline py-2">
        <span>{tasks[item.action] ?? "Saved item"} · {item.state === "REVIEW" ? "Needs review" : item.state.toLowerCase()}</span>
        <button type="button" className="quiet-action px-3 py-2" disabled={busy || Boolean(pending.current)} onClick={() => void inspect(item)}>Review saved item</button></li>)}</ul>
      {summary.gateway.map(item => <div key={item.id} className="flex items-center justify-between gap-2"><p>Online payment evidence needs review.</p>
        <button type="button" className="quiet-action px-3 py-2" disabled={busy || Boolean(pending.current)} onClick={() => void inspect(item, true)}>Review payment evidence</button></div>)}
    </> : null}
    {detail ? <div className="space-y-3 rounded-xl border border-hairline p-4" aria-label="Saved evidence review">
      <h3 className="font-semibold">Original saved evidence</h3>
      {selected.provider ? <ProviderFacts value={detail.original} /> : <Evidence detail={detail} />}
      {detail.current ? <><h3 className="font-semibold">Current official record</h3><Evidence detail={detail} current /></> : null}
      {selected.provider ? <><p>Choose the exact checkout evidence. Recording its review adds no payment, refund, or credit in e-OPD.</p>
        <div><label className="block" htmlFor={`${formId}-checkout`}>Reviewed checkout</label><select id={`${formId}-checkout`} className="form-input" value={reference} disabled={busy || Boolean(pending.current)} onChange={e => { setReference(e.target.value); setConfirmed(false); }}>
          <option value="">Choose a matching checkout</option>{detail.reviewedCheckouts?.map(c => <option key={c.id} value={c.id}>Reviewed {new Date(c.reviewedAt).toLocaleString()} · {c.paidCurrency ?? "Currency not recorded"} {c.paidAmountCentavos == null ? "Amount not recorded" : (c.paidAmountCentavos / 100).toFixed(2)}</option>)}
          {detail.pendingCheckouts?.map(c => <option key={c.id} value={c.id}>Record external investigation · {c.paidCurrency} {(c.paidAmountCentavos / 100).toFixed(2)}</option>)}</select></div>
        {!detail.reviewedCheckouts?.length && !detail.pendingCheckouts?.length ? <p>No completed matching checkout review is available. The clinic remains paused while this payment is investigated.</p> : null}
        {pendingCheckout ? <p>Complete the external financial investigation first and describe its outcome below. This records only the checkout review; e-OPD does not verify the funds or perform an external settlement.</p> : null}</> :
        <div><label className="block" htmlFor={`${formId}-decision`}>Decision</label><select id={`${formId}-decision`} className="form-input" value={decision} disabled={busy || Boolean(pending.current)} onChange={e => setDecision(e.target.value)}><option value="">Choose a decision</option>
          {(detail.registration ? ["CREATE_DISTINCT_PATIENT", "CLOSE_WITHOUT_IMPORT"] : detail.actions ?? []).map(action => <option key={action} value={action}>{labels[action]}</option>)}</select></div>}
      {detail.registration && detail.candidates?.length ? <p>Possible existing records: {detail.candidates.map(c => `${c.name} (${c.dateOfBirth})`).join("; ")}. This action never merges patient records.</p> : null}
      <p>Keeping the official record retains this local evidence without overwriting the official record. A cash match must identify the same visit, full amount, and paper receipt.</p>
      <div><label className="block" htmlFor={`${formId}-reason`}>Reason</label><textarea id={`${formId}-reason`} className="form-input" minLength={5} maxLength={500} value={reason} disabled={busy || Boolean(pending.current)} onChange={e => setReason(e.target.value)} /></div>
      <label className="block"><input type="checkbox" checked={confirmed} disabled={busy || Boolean(pending.current)} onChange={e => setConfirmed(e.target.checked)} /> {pendingCheckout ? "I completed the external financial investigation and checked the exact checkout evidence." : "I checked the original evidence and the official record."}</label>
      <button type="button" className="primary-action px-4 py-2" disabled={busy || !confirmed || reason.trim().length < 5 || !selected.provider && !decision || selected.provider && !reference.trim()}
        onClick={() => void save()}>{busy ? "Saving…" : pending.current ? "Check the same review result" : "Save review decision"}</button>
    </div> : null}
  </section>;
}

import { useEffect, useMemo, useRef, useState } from "react";
import { buildNewBillSnapshot, captureOfflineBill, captureOfflineCash, formatCentavos,
  pendingCashTotals, preparedRateForTurn, selectOfflineBillingVisits } from "./secretary/offlineBilling.js";

const dateTime = (value) => new Date(value).toLocaleString();

export function OfflineBillingWorkspace({ session, snapshot, queueState, writer, syncRefreshKey, onCaptureSaved,
  trackCapture = (operation) => operation() }) {
  const [records, setRecords] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [lineItems, setLineItems] = useState([]);
  const [discount, setDiscount] = useState("0");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busyRef = useRef(false);
  const errorRef = useRef(null);
  const mountedRef = useRef(false);

  async function refresh() {
    const saved = await session.syncRecords();
    if (mountedRef.current) setRecords(saved);
  }
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    session.syncRecords().then((rows) => { if (active) setRecords(rows); })
      .catch(() => { if (active) setError("Saved billing work could not be read. Keep this device and reopen the vault."); });
    return () => { active = false; };
  }, [session, syncRefreshKey, queueState]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  const visits = useMemo(() => selectOfflineBillingVisits(queueState, snapshot, session, records),
    [queueState, snapshot, session, records]);
  const selected = visits.find((visit) => visit.localConsultationId === selectedId) ?? visits[0] ?? null;
  const patient = selected && snapshot.sections.patients.find((row) => row.id === selected.patientId);
  const preparedBill = selected?.preparedBill;
  let rate = null;
  let rateError = "";
  if (selected && !preparedBill && !selected.billAction) {
    try { rate = preparedRateForTurn(snapshot, session, selected); }
    catch (cause) { rateError = cause.message; }
  }
  let preview = null;
  let previewError = "";
  if (rate) {
    try { preview = buildNewBillSnapshot(rate, { lineItems, discount }); }
    catch (cause) { previewError = cause.message; }
  }
  const billSnapshot = selected?.billAction?.payload.snapshot ?? preparedBill?.captureSnapshot ?? null;
  const cashRows = records.filter((row) => row.action.kind === "cash.capture");
  const pending = pendingCashTotals(records);
  const canWrite = Boolean(writer) && !busy;

  async function save(operation) {
    if (!mountedRef.current || busyRef.current || !writer || !selected) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await trackCapture(() => operation(selected.localConsultationId));
      onCaptureSaved?.();
      if (!mountedRef.current) return;
      await refresh();
      if (!mountedRef.current) return;
      setNotice(operation === saveBill
        ? "Local bill saved securely. It is provisional and must pass sync checks."
        : "Cash captured offline - provisional, pending sync/checks. Keep the paper receipt.");
      if (operation === saveCash) { setAmount(""); setReference(""); }
    } catch (cause) {
      if (!mountedRef.current) return;
      setError(`${cause.message} No new capture was confirmed. Check the saved records before retrying.`);
      try { await refresh(); } catch { /* Keep the last readable evidence. */ }
    } finally { busyRef.current = false; if (mountedRef.current) setBusy(false); }
  }
  const saveBill = (id) => captureOfflineBill(session, snapshot, writer, id, { lineItems, discount });
  const saveCash = (id) => captureOfflineCash(session, snapshot, writer, id,
    { method: "CASH", amount, paperReceiptReference: reference });

  return <section className="space-y-4 rounded-lg border border-hairline p-4" aria-labelledby="offline-billing-title">
    <div>
      <h3 id="offline-billing-title" className="font-semibold">Offline consultation billing and onsite cash</h3>
      <p className="mt-1 text-sm text-ink-soft">New bills need a locally finished turn. Eligible prepared bills for already completed visits can also accept cash. New visits still need the doctor's diagnosis and server checks before official payment posting.</p>
      <p className="mt-2 rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">Provisional cash pending: {pending.count} capture{pending.count === 1 ? "" : "s"} · {formatCentavos(pending.amountCentavos)}. This is separate from official collections.</p>
    </div>
    {error && <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm text-pending-800">{notice}</p>}
    {visits.length ? <>
      <label className="block text-sm font-medium" htmlFor="offline-billing-visit">Locally finished visit</label>
      <select id="offline-billing-visit" className="aesthetic-input w-full" value={selected?.localConsultationId ?? ""}
        onChange={(event) => { setSelectedId(event.target.value); setLineItems([]); setDiscount("0"); setAmount(""); setReference(""); setError(""); }}>
        {visits.map((visit) => <option key={visit.localConsultationId} value={visit.localConsultationId}>
          {snapshot.sections.patients.find((row) => row.id === visit.patientId)?.name ?? "Prepared patient"} · {visit.provisionalLabel ?? "Prepared queue turn"}
        </option>)}
      </select>
      <p className="text-sm text-ink-soft">{patient?.name ?? "Prepared patient"} · {selected.finishedAt ? `Local turn finished ${dateTime(selected.finishedAt)}` : "Officially completed in the prepared snapshot"}</p>
      {preparedBill && <p className="text-sm text-ink-soft">Prepared existing bill · Revision {preparedBill.billRevision} · {preparedBill.cashEligible ? "Eligible for offline cash" : "Cash capture unavailable"}</p>}
      {selected.billAction && <p className="text-sm text-ink-soft">Local bill · Revision 1 · Saved {dateTime(selected.billAction.capturedAt)} · Immutable snapshot</p>}
      {rateError && <p role="alert" className="text-sm text-danger-800">{rateError}</p>}
      {rate && <form className="space-y-3 rounded-lg border border-hairline p-3" onSubmit={(event) => { event.preventDefault(); save(saveBill); }}>
        <h4 className="font-medium">New consultation bill</h4>
        <p className="text-sm">Prepared doctor rate: {rate.name} · {formatCentavos(preview?.rateAmountCentavos ?? 0)} · Version {dateTime(rate.updatedAt)}</p>
        {lineItems.map((item, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
          <label className="text-sm">Additional service {index + 1}<input className="aesthetic-input mt-1 w-full" value={item.label} maxLength={150}
            onChange={(event) => setLineItems((rows) => rows.map((row, i) => i === index ? { ...row, label: event.target.value } : row))} disabled={!canWrite} /></label>
          <label className="text-sm">Amount (PHP)<input className="aesthetic-input mt-1 w-full" type="text" inputMode="decimal" value={item.amount}
            onChange={(event) => setLineItems((rows) => rows.map((row, i) => i === index ? { ...row, amount: event.target.value } : row))} disabled={!canWrite} /></label>
          <button type="button" className="quiet-action self-end rounded-lg px-3 py-2" disabled={!canWrite}
            onClick={() => setLineItems((rows) => rows.filter((_, i) => i !== index))}>Remove</button>
        </div>)}
        <button type="button" className="quiet-action rounded-lg px-3 py-2" disabled={!canWrite || lineItems.length >= 20}
          onClick={() => setLineItems((rows) => [...rows, { label: "", amount: "" }])}>Add service</button>
        <label className="block text-sm">Discount (PHP)<input className="aesthetic-input mt-1 w-full" type="text" inputMode="decimal" value={discount}
          onChange={(event) => setDiscount(event.target.value)} disabled={!canWrite} /></label>
        {previewError && <p className="text-sm text-danger-800">{previewError}</p>}
        {preview && <p className="text-sm">Subtotal {formatCentavos(preview.subtotalCentavos)} · Discount {formatCentavos(preview.discountCentavos)} · Due {formatCentavos(preview.amountDueCentavos)}</p>}
        <button type="submit" className="primary-action rounded-lg px-4 py-2" disabled={!canWrite || !preview}>Save provisional bill</button>
      </form>}
      {billSnapshot && <div className="space-y-2 rounded-lg border border-hairline p-3">
        <h4 className="font-medium">Exact saved bill snapshot</h4>
        <p className="text-sm">Base consultation {formatCentavos(billSnapshot.rateAmountCentavos)}{billSnapshot.rateUpdatedAt ? ` · Rate version ${dateTime(billSnapshot.rateUpdatedAt)}` : ""}</p>
        {billSnapshot.lineItems.map((item, index) => <p key={index} className="text-sm">{item.label}: {formatCentavos(item.amountCentavos)}</p>)}
        <p className="font-medium">Subtotal {formatCentavos(billSnapshot.subtotalCentavos)} · Discount {formatCentavos(billSnapshot.discountCentavos)} · Due {formatCentavos(billSnapshot.amountDueCentavos)}</p>
      </div>}
      {billSnapshot && !selected.cashRecord && (!preparedBill || preparedBill.cashEligible) && <form className="space-y-3 rounded-lg border border-hairline p-3" onSubmit={(event) => { event.preventDefault(); save(saveCash); }}>
        <h4 className="font-medium">Record physical cash already received</h4>
        <p className="text-sm text-ink-soft">Method: CASH onsite only. Enter the actual amount; any overpayment stays visible for review.</p>
        <label className="block text-sm" htmlFor="offline-cash-amount">Cash collected (PHP)</label>
        <input id="offline-cash-amount" className="aesthetic-input w-full" type="text" inputMode="decimal" value={amount}
          onChange={(event) => setAmount(event.target.value)} disabled={!canWrite} required />
        <label className="block text-sm" htmlFor="offline-cash-reference">Paper receipt reference</label>
        <input id="offline-cash-reference" className="aesthetic-input w-full" value={reference} maxLength={150}
          onChange={(event) => setReference(event.target.value)} disabled={!canWrite} required />
        <button type="submit" className="primary-action rounded-lg px-4 py-2" disabled={!canWrite || !amount || !reference.trim()}>
          Confirm onsite cash captured
        </button>
      </form>}
    </> : <p className="text-sm text-ink-soft">Finish a local queue turn to create a bill, or prepare an eligible completed bill while online.</p>}
    {cashRows.length > 0 && <div className="space-y-2">
      <h4 className="font-medium">Saved provisional cash evidence</h4>
      <ul className="space-y-2">{cashRows.map((row) => {
        const visit = visits.find((candidate) => candidate.cashRecord?.action.actionId === row.action.actionId);
        const patientName = snapshot.sections.patients.find((person) => person.id === visit?.patientId)?.name ?? "Prepared patient";
        return <li key={row.action.actionId} className="rounded-lg border border-pending-200 bg-pending-50 p-3 text-sm">
        <p className="font-medium">{row.acknowledgement?.state === "APPLIED" ? "Cash capture applied by the server; check the official payment record"
          : row.acknowledgement?.state === "RESOLVED" ? "Cash capture resolved after review; check the official payment record"
            : "Cash captured offline - provisional, pending sync/checks"}</p>
        <p>{patientName} · {visit?.provisionalLabel ?? "Prepared visit"} · Visit {visit?.appointmentId ?? visit?.localConsultationId ?? "pending review"}</p>
        <p>Paper receipt {row.action.payload.paperReceiptReference} · {dateTime(row.action.payload.collectedAt)}</p>
        <p>Collected {formatCentavos(row.action.payload.amountCollectedCentavos)} · Bill due {formatCentavos(row.action.payload.snapshot.amountDueCentavos)}
          {row.action.payload.amountCollectedCentavos > row.action.payload.snapshot.amountDueCentavos
            ? ` · Overpayment ${formatCentavos(row.action.payload.amountCollectedCentavos - row.action.payload.snapshot.amountDueCentavos)}` : ""}</p>
        <p>Local evidence {row.action.actionId} · {row.acknowledgement?.state ?? "Pending upload"}</p>
      </li>; })}</ul>
    </div>}
  </section>;
}

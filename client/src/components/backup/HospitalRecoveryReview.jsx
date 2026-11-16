import { useState } from "react";
import { ConfirmDialog } from "../common/ConfirmDialog.jsx";

export function HospitalRecoveryReview({ recovery, busy, onDecision }) {
  const [decision, setDecision] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState("");
  if (!recovery || !recovery.active) return null;
  const financial = recovery.financialReview;
  async function confirm() {
    try { await onDecision(decision, acknowledged); setDecision(""); }
    catch { setError("The recovery action failed. Review the current recovery status and try again."); }
  }
  return <section className="mt-4 rounded-xl border border-pending-200 bg-pending-50 p-4 text-sm text-pending-900" aria-label="Hospital recovery review">
    <h3 className="font-semibold">Hospital access is paused</h3>
    <p className="mt-1">Recovery phase: {recovery.phase.replaceAll("_", " ").toLowerCase()}.</p>
    {recovery.failurePhase ? <p className="mt-1">Recovery stopped during {recovery.failurePhase.replaceAll("_", " ").toLowerCase()}.</p> : null}
    {recovery.phase === "ROLLED_BACK" ? <p className="mt-2">The safety database has been restored. Review the result and reopen when ready.</p> : null}
    {recovery.securityReview ? <p className="mt-2">Current access restrictions and role permissions were preserved for {recovery.securityReview.accountsPreserved} accounts. {recovery.securityReview.accountsDisabled} accounts were disabled because their current identity could not be retained. {recovery.securityReview.recordLinksRequiringVerification} record connections need staff verification; {recovery.securityReview.secretariesDisabled} secretary profiles were disabled because their current doctor assignment could not be retained.</p> : null}
    {recovery.checks?.modules ? <p className="mt-2">{recovery.checks.modules.patients} patients · {recovery.checks.modules.visits} visits · {recovery.checks.modules.payments} payments · {recovery.checks.documents?.files ?? 0} documents · {recovery.checks.doctorPictures ?? 0} doctor photos verified.</p> : null}
    <p className="mt-2">{recovery.suppressedMessages} pending or processing SMS messages were held to prevent duplicate delivery. Review them before arranging any resend.</p>
    {financial ? <div className="mt-2">
      <p>{financial.preservedReceipts} matching payment records preserved from the safety database. {financial.quarantinedBills} bills require secretary reconciliation.</p>
      <p>{financial.missingBills.length} payment records need manual re-entry with their missing visits or requests. {financial.changedBills.length} changed bills need comparison against the hospital receipts.</p>
      {financial.missingBills.length || financial.changedBills.length ? <details className="mt-2">
        <summary className="cursor-pointer font-semibold">Review payment differences</summary>
        <ul className="mt-2 space-y-2 break-words">
          {financial.missingBills.map(row => <li key={row.paymentId}>Missing bill {row.paymentId} · {row.method} · Paid PHP {Number(row.amountPaid).toFixed(2)} · {row.reference || "No external reference"}</li>)}
          {financial.changedBills.map(row => <li key={row.current.paymentId}>Changed bill {row.current.paymentId} · Current paid PHP {Number(row.current.amountPaid).toFixed(2)} · {row.current.reference || row.current.checkoutSessionId || row.current.paymentIntentId || "No external reference"}</li>)}
        </ul>
      </details> : null}
    </div> : null}
    {recovery.providers ? <p className="mt-2">PayMongo: {recovery.providers.checked} status checks completed; {recovery.providers.failed.length} bills could not be checked. {recovery.providers.reconciliationRequired} checkout records remain held for reconciliation.</p> : null}
    {recovery.cleanupErrors?.length ? <p className="mt-2">Recovery file cleanup needs operator attention: {recovery.cleanupErrors.join(", ")}.</p> : null}
    <div className="mt-4 flex flex-wrap gap-2">
      {recovery.canReopen ? <button type="button" disabled={busy} onClick={() => { setAcknowledged(false); setError(""); setDecision("reopen"); }} className="primary-action px-4 py-2.5 text-sm disabled:opacity-50">Review and reopen system</button> : null}
      {recovery.canRollback ? <button type="button" disabled={busy} onClick={() => { setError(""); setDecision("rollback"); }} className="quiet-action px-4 py-2.5 text-sm disabled:opacity-50">Restore safety database</button> : null}
    </div>
    <ConfirmDialog open={Boolean(decision)} title={decision === "reopen" ? "Reopen hospital system" : "Restore safety database"}
      description={decision === "reopen" ? "Confirm the recovered records and payment differences have been reviewed. Bills held for reconciliation remain protected after reopening." : "This returns the database to its state immediately before this recovery. Hospital access stays paused until reviewed."}
      confirmLabel={decision === "reopen" ? "Reopen system" : "Restore safety database"} tone={decision === "rollback" ? "danger" : "default"}
      busy={busy} confirmDisabled={decision === "reopen" && !acknowledged} onConfirm={() => void confirm()} onCancel={() => { if (!busy) setDecision(""); }} error={error}>
      {decision === "reopen" ? <label className="flex gap-3 text-sm text-ink">
        <input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} disabled={busy} />
        I reviewed the restored records, preserved receipts, missing or changed bills, held payments, and pending notification results.
      </label> : null}
    </ConfirmDialog>
  </section>;
}

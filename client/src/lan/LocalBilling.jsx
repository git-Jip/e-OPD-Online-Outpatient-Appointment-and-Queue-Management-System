import { FormDialog } from "../components/common/FormDialog.jsx";
import { FormField } from "../components/common/FormField.jsx";
import { AdditionalServiceRows } from "../components/common/AdditionalServiceRows.jsx";
import { billAmounts, formatLanMoney, minorUnits } from "../../../shared/lanMoney.js";

const button = "quiet-action px-3 py-2 text-sm disabled:opacity-50";
export function LocalBilling({ billing, locked, onCommand, draft, onDraftChange }) {
  if (!billing) return null;
  const edit = draft.billing;
  const selected = billing.visits.find(row => row.visitId === edit?.visitId);
  const change = value => onDraftChange(current => ({ ...current, billing: value }));
  const stale = Boolean(selected && edit.expectedBillVersion !== selected.version);
  const disabled = locked || stale || Boolean(selected?.cash);
  let totals;
  try { if (edit?.kind === "bill") totals = billAmounts(edit.base.amount, edit.lineItems, edit.totalDiscount); } catch { /* Invalid input cannot be submitted. */ }
  const billValid = Boolean(totals && edit.lineItems.every(row => row.label.trim().length >= 2 && row.label.trim().length <= 150 && minorUnits(row.amount) > 0n));
  let cashValid = false;
  try { cashValid = edit?.kind === "cash" && minorUnits(edit.amountPaid) === minorUnits(selected.snapshot.amountDue) && edit.confirmed &&
    /^[A-Za-z0-9][A-Za-z0-9 /._-]*$/.test(edit.receiptSeries) && /^\d{1,30}$/.test(edit.receiptNumber); } catch { /* Keep incomplete input on screen. */ }
  const close = () => { if (!locked) change(null); };
  return <section className="space-y-4 rounded-2xl border border-hairline bg-white p-5" aria-label="Local consultation billing">
    <h2 className="text-lg font-semibold">Consultation bills</h2>
    <p className="text-sm text-ink-soft">Cash only during local operation. Bills and recorded cash await cloud reconciliation.</p>
    {!billing.visits.length ? <p className="text-sm">Completed consultations will appear here.</p> : null}
    {billing.visits.map(row => <article key={row.visitId} className="space-y-2 rounded-xl border border-hairline p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{row.name}</h3>
        <span className="text-sm">{formatLanMoney(row.snapshot.amountDue)} · {row.cash ? "Cash recorded locally" : row.status === "POSTED" ? "Posted bill" : "Draft bill"}</span></div>
      {row.blocked && !row.cash ? <p className="text-sm">{row.blocked}</p> : null}
      {row.cash ? <p className="break-words text-sm">Paper receipt: {row.cash.receiptSeries} / {row.cash.receiptNumber} · {formatLanMoney(row.cash.amount)} · {new Date(row.cash.collectedAt).toLocaleString()}. Awaiting cloud reconciliation.</p> : <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={locked || Boolean(row.blocked)} onClick={() => change({ kind: "bill", visitId: row.visitId,
          expectedBillVersion: row.version, ...structuredClone(row.snapshot) })}>{row.status === "POSTED" ? "Edit bill" : "Review and post bill"}</button>
        {row.status === "POSTED" ? <button type="button" className={button} disabled={locked || Boolean(row.blocked)} onClick={() => change({
          kind: "cash", visitId: row.visitId, expectedBillVersion: row.version, amountPaid: row.snapshot.amountDue, receiptSeries: "", receiptNumber: "", confirmed: false,
        })}>Record cash received</button> : null}
      </div>}
    </article>)}
    {selected && edit ? <FormDialog open onClose={close} title={edit.kind === "cash" ? "Record cash received" : "Review consultation bill"}
      description={`${selected.name} · Saved bill revision ${selected.version}`} scrollBody>
      {stale ? <p role="status">The bill changed on another device. Your input is retained. Close and review the latest bill before continuing.</p> : null}
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        if (disabled) return;
        const saved = () => change(null);
        if (edit.kind === "cash" && cashValid) void onCommand({ action: "RECORD_CASH", visitId: edit.visitId, expectedBillVersion: edit.expectedBillVersion,
          method: "CASH", amountPaid: edit.amountPaid, receiptSeries: edit.receiptSeries, receiptNumber: edit.receiptNumber }, saved);
        else if (edit.kind === "bill" && billValid) void onCommand({ action: "SAVE_BILL", visitId: edit.visitId, expectedBillVersion: edit.expectedBillVersion,
          rateId: edit.rateId, rateRevision: edit.rateRevision, lineItems: edit.lineItems.map(row => ({ label: row.label.trim(), amount: row.amount })),
          totalDiscount: edit.totalDiscount, post: event.nativeEvent.submitter?.value !== "draft" }, saved);
      }}>
        <fieldset disabled={disabled} className="min-w-0 space-y-4">
          {edit.kind === "bill" ? <>
            <label className="block text-sm font-semibold">Base consultation fee
              <select className="aesthetic-input mt-1" value={edit.rateId} onChange={event => {
                const rate = billing.rates.find(row => row.id === event.target.value);
                const saved = selected.snapshot.rateId === event.target.value;
                change({ ...edit, rateId: event.target.value, rateRevision: saved ? selected.snapshot.rateRevision : rate.updatedAt,
                  base: saved ? selected.snapshot.base : { label: rate.name, amount: rate.amount } });
              }}>
                {!billing.rates.some(rate => rate.id === selected.snapshot.rateId) ? <option value={selected.snapshot.rateId}>Saved bill rate</option> : null}
                {billing.rates.map(rate => <option key={rate.id} value={rate.id}>{rate.name} · {formatLanMoney(rate.id === selected.snapshot.rateId ? selected.snapshot.base.amount : rate.amount)}</option>)}
              </select>
            </label>
            <div className="space-y-3"><p className="text-sm font-semibold">Additional services</p>
              <AdditionalServiceRows services={edit.lineItems} onChange={(index, field, value) => change({ ...edit,
                lineItems: edit.lineItems.map((row, position) => position === index ? { ...row, [field]: value } : row) })}
                onRemove={index => change({ ...edit, lineItems: edit.lineItems.filter((_, position) => position !== index) })} />
              <button type="button" className={button} disabled={edit.lineItems.length >= 20} onClick={() => change({ ...edit, lineItems: [...edit.lineItems, { label: "", amount: "" }] })}>Add service</button>
            </div>
            <FormField label="Discount" name="localDiscount" required type="number" min="0" max="1000000" step="0.01" value={edit.totalDiscount}
              onChange={event => change({ ...edit, totalDiscount: event.target.value })} />
            <p className="text-sm" role="status">{totals ? `Subtotal ${formatLanMoney(totals.subtotal)} · Amount due ${formatLanMoney(totals.amountDue)}` : "Complete all amounts. A local bill must have a positive balance."}</p>
          </> : <>
            <p className="text-sm">Confirm only after receiving the full cash amount and issuing the paper receipt. The clinic server records the collection time. This records local evidence; cloud confirmation is still pending.</p>
            <FormField label="Cash received" name="localCashAmount" required type="number" min="0.01" step="0.01" value={edit.amountPaid} onChange={event => change({ ...edit, amountPaid: event.target.value })} />
            <FormField label="Paper receipt series or book" name="localReceiptSeries" required maxLength={50} value={edit.receiptSeries} onChange={event => change({ ...edit, receiptSeries: event.target.value })} />
            <FormField label="Paper receipt number" name="localReceiptNumber" required inputMode="numeric" pattern="[0-9]{1,30}" maxLength={30} value={edit.receiptNumber} onChange={event => change({ ...edit, receiptNumber: event.target.value })} />
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={edit.confirmed} onChange={event => change({ ...edit, confirmed: event.target.checked })} />I have received the full cash amount and recorded the paper receipt.</label>
          </>}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <button type="submit" value="post" className="primary-action px-4 py-2 text-sm disabled:opacity-50" disabled={disabled || !(edit.kind === "cash" ? cashValid : billValid)}>{edit.kind === "cash" ? "Confirm cash received" : "Post bill"}</button>
          {edit.kind === "bill" && selected.status === "DRAFT" ? <button type="submit" value="draft" className={button} disabled={disabled || !billValid}>Save draft</button> : null}
          <button type="button" className={button} disabled={locked} onClick={close}>Close</button>
        </div>
      </form>
    </FormDialog> : null}
  </section>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { SecretaryQueueWorkspace } from "../../offline/SecretaryQueueWorkspace.jsx";
import { useOpenDashboardOfflineContext } from "../../offline/openDashboardOfflineContext.js";
import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import { getApiError } from "../../services/api.js";
import {
  generateSecretaryPaymentQr,
  getSecretaryCheckoutExceptions,
  getDoctorAppointments,
  getDoctorPriceRules,
  getSecretaryPaymentQrStatus,
  getSecretaryPayments,
  getSecretaryPaymentHistory,
  saveSecretaryMedicalRequestPayment,
  saveSecretaryPayment,
  reviewSecretaryCheckoutException,
  verifySecretaryPayment,
} from "../../services/doctorModuleService.js";

/* Module scope so this array keeps one identity across renders. Passed inline
   as a literal it was a new array every render, which made PaymentWorkspacePage
   rebuild loadData every render, which re-fired the effect that calls loadData
   -- an endless render/request loop that unmounted the page. */
const billableStatuses = ["COMPLETED"];

const checkoutReasonLabels = {
  AMOUNT_OR_CURRENCY_MISMATCH: "Gateway amount or currency differs from the checkout",
  CHECKOUT_OUTCOME_UNCERTAIN: "Checkout creation could not be confirmed",
  GATEWAY_PAYMENT_ID_MISSING: "Gateway payment ID is missing",
  LEGACY_AMOUNT_UNKNOWN: "Original checkout amount could not be confirmed",
  NEW_PAYMENT_EVIDENCE_AFTER_REVIEW: "New gateway payment details arrived after staff review",
  PAID_DURING_CHECKOUT_CHANGE: "Payment arrived while the checkout was changing",
  SUPERSEDED_OR_CHANGED_BILL: "Payment belongs to an older checkout or changed bill",
};

function gatewayAmount(centavos, currency) {
  return centavos === null || centavos === undefined
    ? "Unknown"
    : `${currency || "PHP"} ${(centavos / 100).toFixed(2)}`;
}

function CheckoutReconciliationPanel({ active }) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [cursorHistory, setCursorHistory] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const latestRequest = useRef(0);
  const [notes, setNotes] = useState({});
  const [checkoutIds, setCheckoutIds] = useState({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!active) latestRequest.current += 1;
  }, [active]);

  const load = useCallback(async () => {
    if (!active) return;
    const requestId = ++latestRequest.current;
    setLoading(true);
    try {
      const page = await getSecretaryCheckoutExceptions(cursor);
      if (requestId !== latestRequest.current) return;
      setItems(page.exceptions);
      setNextCursor(page.nextCursor);
      setError("");
    } catch (requestError) {
      if (requestId === latestRequest.current) setError(getApiError(requestError));
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [active, cursor]);

  useEffect(() => {
    if (!active) return undefined;
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  async function markReviewed(item) {
    const note = notes[item.id]?.trim() ?? "";
    const checkoutSessionId = checkoutIds[item.id]?.trim() ?? "";
    if (!note) {
      setError("Enter a review note before marking an item reviewed.");
      return;
    }
    if (item.reason === "CHECKOUT_OUTCOME_UNCERTAIN" && !checkoutSessionId) {
      setError("Enter the exact PayMongo checkout ID before resolving this request.");
      return;
    }
    setBusyId(item.id);
    setError("");
    setMessage("");
    try {
      await reviewSecretaryCheckoutException(item.id, note, checkoutSessionId || undefined);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setNotes((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      setCheckoutIds((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      setMessage("Checkout exception marked reviewed. The bill was not credited or refunded.");
      if (items.length === 1 && cursorHistory.length > 0) {
        setCursor(cursorHistory.at(-1) ?? null);
        setCursorHistory((history) => history.slice(0, -1));
      } else {
        await load();
      }
    } catch (requestError) {
      if (requestError.response?.status === 409) {
        setNotes((current) => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
        setCheckoutIds((current) => {
          const next = { ...current };
          delete next[item.id];
          return next;
        });
        await load();
      }
      setError(getApiError(requestError));
    } finally {
      setBusyId("");
    }
  }

  const hasQueue = items.length > 0 || cursorHistory.length > 0 || Boolean(nextCursor);

  return (
    <>
      {hasQueue ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pending-200 bg-pending-50 p-4">
          <p className="text-sm font-semibold text-pending-800">
            {loading
              ? "Updating checkout follow-up"
              : items.length === 0
                ? "Review checkout follow-up"
                : `${items.length} checkout ${items.length === 1 ? "payment needs" : "payments need"} follow-up`}
          </p>
          <button
            type="button"
            className="quiet-action"
            onClick={() => { setMessage(""); setOpen(true); }}
          >
            Review
          </button>
        </div>
      ) : null}
      {error && !open ? (
        <div className="status-error mt-3 flex flex-wrap items-center gap-3" role="alert">
          <span>{error}</span>
          <button type="button" className="quiet-action" onClick={load}>Try again</button>
        </div>
      ) : null}
      <FormDialog
        open={active && open}
        onClose={() => setOpen(false)}
        maxWidthClassName="max-w-5xl"
        scrollBody
        title="Checkout payments needing follow-up"
        description="Review a payment here only after handling the money outside e-OPD. This action does not refund or credit a bill."
        footer={(
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              className="quiet-action"
              disabled={loading || Boolean(busyId) || cursorHistory.length === 0}
              onClick={() => {
                setCursor(cursorHistory.at(-1) ?? null);
                setCursorHistory((history) => history.slice(0, -1));
              }}
            >
              Previous checkout payments
            </button>
            <span className="text-sm text-ink-soft">Page {cursorHistory.length + 1}</span>
            <button
              type="button"
              className="quiet-action"
              disabled={loading || Boolean(busyId) || !nextCursor}
              onClick={() => {
                setCursorHistory((history) => [...history, cursor]);
                setCursor(nextCursor);
              }}
            >
              Next checkout payments
            </button>
          </div>
        )}
      >
        {error ? <p className="status-error" role="alert">{error}</p> : null}
        {message ? <p className="status-success" role="status">{message}</p> : null}
        {loading ? <p className="mt-4 text-sm text-ink-soft">Loading checkout payments...</p> : null}
        {!loading && items.length === 0 ? (
          <p className="mt-4 text-sm text-ink-soft">
            {cursorHistory.length > 0
              ? "No checkout payments remain on this page. Go to the previous page."
              : "No checkout payments need follow-up."}
          </p>
        ) : (
          <div className="mt-4 grid gap-3">
          {items.map((item) => (
            <article key={item.id} className="rounded-lg border border-hairline p-4">
              <h3 className="font-semibold text-ink">{item.patientName} · {item.context}</h3>
              <p className="mt-1 text-sm text-ink-soft">
                Gateway: {gatewayAmount(item.paidAmountCentavos, item.paidCurrency)} · Expected: {gatewayAmount(item.expectedAmountCentavos, item.expectedCurrency)} · Current bill: PHP {Number(item.billAmountDue).toFixed(2)} ({item.billStatus})
              </p>
              <p className="mt-1 text-sm text-ink-soft">
                Reason: {checkoutReasonLabels[item.reason] ?? "Checkout needs manual review"} · {item.paidAt
                  ? `Paid: ${new Date(item.paidAt).toLocaleString()}`
                  : `Checkout requested: ${item.requestedAt
                    ? new Date(item.requestedAt).toLocaleString() : "Time unavailable"}`}
              </p>
              <p className="mt-1 break-all text-xs text-ink-soft">
                Checkout {item.checkoutSessionId ?? "Unknown"} · Payment {item.gatewayPaymentId ?? "Unknown"}
              </p>
              {item.reason === "CHECKOUT_OUTCOME_UNCERTAIN" ? (
                <>
                  <p className="mt-2 text-sm text-ink-soft">
                    Find the exact checkout in PayMongo using request {item.id}. The bill stays blocked until e-OPD confirms that checkout is expired. If no checkout can be found, leave this item open.
                  </p>
                  <label className="mt-3 block text-sm text-ink" htmlFor={`checkout-id-${item.id}`}>
                    Exact PayMongo checkout ID
                  </label>
                  <input
                    id={`checkout-id-${item.id}`}
                    value={checkoutIds[item.id] ?? ""}
                    maxLength={100}
                    onChange={(event) => setCheckoutIds((current) => ({
                      ...current, [item.id]: event.target.value,
                    }))}
                    className="aesthetic-input mt-1 w-full"
                    placeholder="cs_..."
                  />
                </>
              ) : null}
              <label className="mt-3 block text-sm text-ink" htmlFor={`checkout-note-${item.id}`}>
                Resolution note
              </label>
              <textarea
                id={`checkout-note-${item.id}`}
                value={notes[item.id] ?? ""}
                maxLength={1000}
                onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                className="aesthetic-input mt-1 min-h-20 w-full"
                placeholder="Record how the payment was handled outside e-OPD"
              />
              <button
                type="button"
                className="quiet-action mt-3"
                disabled={busyId === item.id || !(notes[item.id] ?? "").trim() ||
                  (item.reason === "CHECKOUT_OUTCOME_UNCERTAIN" &&
                    !(checkoutIds[item.id] ?? "").trim())}
                onClick={() => markReviewed(item)}
              >
                {busyId === item.id ? "Saving review..." : "Mark reviewed"}
              </button>
            </article>
          ))}
          </div>
        )}
      </FormDialog>
    </>
  );
}

function SecretaryPaymentsOnlinePage({ active }) {
  const getBillableAppointments = useCallback(
    async (filters) => {
      const result = await getDoctorAppointments(filters);
      return result.appointments;
    },
    [],
  );

  return (
    <PaymentWorkspacePage
      active={active}
      getAppointmentsForBilling={getBillableAppointments}
      getPaymentRecords={getSecretaryPayments}
      getHistoryPage={getSecretaryPaymentHistory}
      generatePaymentQr={generateSecretaryPaymentQr}
      getPaymentQrStatus={getSecretaryPaymentQrStatus}
      getPriceRules={getDoctorPriceRules}
      saveMedicalRequestPaymentRecord={saveSecretaryMedicalRequestPayment}
      savePaymentRecord={saveSecretaryPayment}
      verifyPaymentRecord={verifySecretaryPayment}
      canVerifyPayments
      recordMode="CHARGE_ONLY"
      billableStatuses={billableStatuses}
      showHeaderControls={false}
      headerVariant="compact"
      filterPaymentsByDate={false}
      autoRefreshMs={active ? 10000 : 0}
      headerEyebrow="Secretary billing"
      headerTitle="Payments"
      headerDescription="Review bills, record received payments, and resolve exceptional online payments for the assigned doctor."
      reconciliationPanel={<CheckoutReconciliationPanel active={active} />}
    />
  );
}

export function SecretaryPaymentsPage() {
  const { offlineNow, offline, restoredOffline } = useOpenDashboardOfflineContext();
  const { onCaptureSaved, syncStatus } = useOutletContext() ?? {};
  const showPreparedOffline = Boolean(offlineNow && offline.session && offline.snapshot);
  return <>
    {showPreparedOffline && <section>
      <PageHeader title="Payments" description="Review provisional bills and onsite cash saved on this device for the assigned doctor." />
      <div className="mt-5"><SecretaryQueueWorkspace mode="payments" session={offline.session}
        snapshot={offline.snapshot} syncRefreshKey={syncStatus} onCaptureSaved={onCaptureSaved} /></div>
    </section>}
    {!restoredOffline && <div inert={offlineNow}>
      <SecretaryPaymentsOnlinePage active={!offlineNow} />
    </div>}
  </>;
}

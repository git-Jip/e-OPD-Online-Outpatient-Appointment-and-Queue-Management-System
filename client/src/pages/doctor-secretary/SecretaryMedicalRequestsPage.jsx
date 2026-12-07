import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { Pager } from "../../components/common/Pager.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import { isVisitProof, medicalRequestName } from "../../../../shared/medicalRequestCertificates.js";
import {
  fulfillSecretaryMedicalRequest,
  getSecretaryMedicalRequestDocument,
  getSecretaryMedicalRequests,
  reviewSecretaryMedicalRequest,
} from "../../services/doctorModuleService.js";

function formatLabel(value) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}
const activeStatuses = new Set(["PENDING", "IN_REVIEW", "READY_FOR_RELEASE"]);
const pageSize = 10;
function canRejectRequest(request) {
  return ["PENDING", "IN_REVIEW"].includes(request.status) && !request.document &&
    !isVisitProof(request) && (request.requiresPaymentFirst && request.payment?.status === "VERIFIED" ||
    !request.payment || (!request.payment.isPosted && ["UNPAID", "REJECTED"].includes(request.payment.status)));
}
function deliveryStatus(request) {
  if (request.status === "RELEASED") return request.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent to patient";
  return request.status === "READY_FOR_RELEASE" ? "Document prepared" : undefined;
}
function dateLabel(value, withTime = false) {
  if (!value) return "Not recorded";
  const date = new Date(value.length === 10 ? `${value}T00:00:00+08:00` : value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) });
}
function amountLabel(value) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(Number(value ?? 0));
}
async function errorMessage(error) {
  if (error.response?.data instanceof Blob) {
    try { return getApiError({ ...error, response: { ...error.response, data: JSON.parse(await error.response.data.text()) } }); }
    catch { return "The document could not be opened. Please try again."; }
  }
  return getApiError(error);
}

export function SecretaryMedicalRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [refundReference, setRefundReference] = useState("");
  const [refundConfirmed, setRefundConfirmed] = useState(false);
  const [view, setView] = useState("WORK");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [detailsId, setDetailsId] = useState("");
  const [rejectingId, setRejectingId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [updatingId, setUpdatingId] = useState("");
  const [completionTarget, setCompletionTarget] = useState(null);
  const [completionError, setCompletionError] = useState("");
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const previewUrlRef = useRef(null);
  const previewFrameRef = useRef(null);
  const loadEpochRef = useRef(0);

  const loadRequests = useCallback(async ({ silent = false } = {}) => {
    if (busyRef.current) return;
    const epoch = ++loadEpochRef.current;
    if (!silent) setLoading(true);
    try {
      const result = await getSecretaryMedicalRequests();
      if (mountedRef.current && epoch === loadEpochRef.current) { setRequests(result.requests); setError(""); }
    } catch (requestError) {
      if (mountedRef.current && epoch === loadEpochRef.current) setError(getApiError(requestError));
    } finally {
      if (mountedRef.current && epoch === loadEpochRef.current) setLoading(false);
    }
  }, []);
  useEffect(() => { mountedRef.current = true; loadRequests(); return () => { mountedRef.current = false; if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current); }; }, [loadRequests]);
  useRealtimeRefresh(() => loadRequests({ silent: true }));
  useEffect(() => {
    const intervalId = window.setInterval(() => { if (document.visibilityState === "visible") loadRequests({ silent: true }); }, 10000);
    return () => window.clearInterval(intervalId);
  }, [loadRequests]);

  const visibleRequests = useMemo(() => {
    const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return requests.filter((request) => {
      if ((view === "WORK") !== activeStatuses.has(request.status)) return false;
      const text = [request.patient?.name, request.patient?.contactNumber, request.patient?.email,
        request.priceRule?.name, formatLabel(request.requestType), request.purpose].filter(Boolean).join(" ").toLocaleLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }, [requests, view, search]);
  const pageCount = Math.max(1, Math.ceil(visibleRequests.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRequests = visibleRequests.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const detailsRequest = requests.find((request) => request.id === detailsId);
  function closeDetails() {
    if (busyRef.current) return;
    setDetailsId(""); setRejectingId(""); setRejectionReason(""); setRefundReference(""); setRefundConfirmed(false);
  }
  function changeView(nextView) {
    setView(nextView); setDetailsId(""); setPage(1);
  }
  function navigateTabs(event) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || updatingId) return;
    event.preventDefault();
    const nextView = event.key === "Home" ? "WORK" : event.key === "End" ? "HISTORY" : view === "WORK" ? "HISTORY" : "WORK";
    changeView(nextView);
    document.getElementById(`request-tab-${nextView}`)?.focus();
  }
  function startAction(requestId) {
    if (busyRef.current) return false;
    busyRef.current = true; loadEpochRef.current++; setUpdatingId(requestId); setLoading(false); setError(""); setMessage(""); return true;
  }
  function endAction() { busyRef.current = false; if (mountedRef.current) setUpdatingId(""); }
  function applyRequest(request) { setRequests((current) => current.map((item) => item.id === request.id ? request : item)); }
  function closePreview() {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null; setPreview(null);
  }
  async function openDocument(request, print = false) {
    if (!startAction(request.id)) return;
    try {
      const blob = await getSecretaryMedicalRequestDocument(request.id);
      if (!mountedRef.current) return;
      closePreview();
      const url = URL.createObjectURL(blob); previewUrlRef.current = url;
      setPreview({ url, request, print });
    } catch (requestError) { const text = await errorMessage(requestError); if (mountedRef.current) setError(text); }
    finally { endAction(); }
  }
  function printDocument() {
    try { previewFrameRef.current?.contentWindow?.print(); }
    catch { setError("Open the document in a new tab to print it."); }
  }
  async function fulfill(request, action) {
    if (!startAction(request.id)) return;
    setCompletionError("");
    try {
      const updated = await fulfillSecretaryMedicalRequest(request.id, action);
      if (!mountedRef.current) return;
      applyRequest(updated); setCompletionTarget(null);
      setMessage(action === "COMPLETE_PICKUP" ? "Medical request completed." : "Document sent to the patient.");
    } catch (requestError) {
      if (mountedRef.current) {
        if (action === "COMPLETE_PICKUP") setCompletionError(getApiError(requestError));
        else setError(getApiError(requestError));
      }
    } finally { endAction(); }
  }
  async function reject(requestId) {
    if (!startAction(requestId)) return;
    try {
      const updated = await reviewSecretaryMedicalRequest(requestId, { status: "REJECTED", rejectionReason });
      if (!mountedRef.current) return;
      applyRequest(updated); setMessage("Medical request rejected."); setDetailsId(""); setRejectingId(""); setRejectionReason("");
    } catch (requestError) { if (mountedRef.current) setError(getApiError(requestError)); }
    finally { endAction(); }
  }

  async function recordRefund(requestId) {
    if (!startAction(requestId)) return;
    try {
      const updated = await fulfillSecretaryMedicalRequest(requestId, "RECORD_REFUND", { reference: refundReference, confirmed: refundConfirmed });
      if (!mountedRef.current) return;
      applyRequest(updated); setMessage("Completed hospital refund recorded."); setRefundReference(""); setRefundConfirmed(false);
    } catch (requestError) { if (mountedRef.current) setError(getApiError(requestError)); }
    finally { endAction(); }
  }

  return <section className="space-y-6">
    <header className="flex items-start gap-4 py-1 sm:py-2">
      <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-700 sm:flex"><LineIcon name="document" className="h-6 w-6" /></span>
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-700">Patient documents</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Certificates &amp; Requests</h1>
        <p className="mt-2 text-sm leading-6 text-ink-soft">Prepare payments and complete hospital handovers. Prepared online copies send automatically after payment verification.</p>
      </div>
    </header>
    {message ? <div role="status" className="status-success">{message}</div> : null}
    {error ? <div role="alert" className="status-error">{error}</div> : null}

    <section aria-label="Medical request worklist" className="overflow-hidden rounded-2xl border border-hairline bg-white">
      <div className="flex flex-col gap-4 border-b border-hairline p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div role="tablist" aria-label="Medical request views" onKeyDown={navigateTabs} className="flex w-fit max-w-full shrink-0 gap-1 rounded-xl bg-canvas-soft p-1">
          {[{ value: "WORK", label: "Active requests" }, { value: "HISTORY", label: "History" }].map((tab) => <button key={tab.value} id={`request-tab-${tab.value}`} type="button" role="tab" aria-selected={view === tab.value} data-view-tab aria-controls="request-worklist" tabIndex={view === tab.value ? 0 : -1} disabled={Boolean(updatingId)} onClick={() => changeView(tab.value)} className={`flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50 sm:px-4 ${view === tab.value ? "bg-white text-brand-800 shadow-sm" : "text-ink-soft hover:text-ink"}`}>
            {tab.label}
          </button>)}
        </div>
        <label className="relative block w-full xl:max-w-sm">
          <span className="sr-only">Search requests</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" strokeLinecap="round" /></svg>
          <input type="search" value={search} maxLength={150} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search patient or document" className="aesthetic-input min-h-11 rounded-xl py-2.5 pl-10 pr-3 text-sm" />
        </label>
      </div>
      <div className="hidden grid-cols-[minmax(0,1.25fr)_minmax(0,.85fr)_minmax(0,.7fr)_minmax(0,1.2fr)] gap-5 border-b border-hairline bg-canvas-soft/60 px-6 py-3 text-xs font-medium text-ink-soft xl:grid" aria-hidden="true"><span>Patient / document</span><span>Delivery</span><span>Payment</span><span className="text-right">Actions</span></div>
      <div id="request-worklist" role="tabpanel" aria-labelledby={`request-tab-${view}`} aria-busy={loading}>
        {loading ? <div className="p-10 text-center text-sm text-ink-soft">Loading medical requests...</div> : visibleRequests.length === 0 ? <div className="flex flex-col items-center px-5 py-14 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name={view === "WORK" ? "document" : "archive"} /></span>
          <h2 className="mt-4 text-base font-semibold text-ink">{search.trim() ? "No matching requests" : view === "WORK" ? "You're all caught up" : "No request history yet"}</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">{search.trim() ? "Try another patient name, contact number, or document." : view === "WORK" ? "New requests will appear here when they are submitted or prepared by the doctor." : "Completed, sent, and closed requests will appear here."}</p>
          {search.trim() ? <button type="button" onClick={() => { setSearch(""); setPage(1); }} className="mt-4 rounded-lg px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">Clear search</button> : null}
        </div> : pageRequests.map((request) => {
          const pickup = request.deliveryMethod === "HOSPITAL_PICKUP";
          const paid = request.payment?.status === "VERIFIED";
          const prepared = Boolean(request.document) && ["READY_FOR_RELEASE", "RELEASED"].includes(request.status);
          const ready = prepared && request.status === "READY_FOR_RELEASE";
          const printable = prepared && paid;
          const certificate = request.requestType === "MEDICAL_CERTIFICATE";
          const actionClass = "inline-flex min-h-10 items-center justify-center rounded-lg border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50";
          const primaryClass = "inline-flex min-h-10 items-center justify-center rounded-lg border border-brand-700 bg-brand-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50";
          return <article key={request.id} className="grid min-w-0 grid-cols-2 items-start gap-x-5 gap-y-4 border-b border-hairline p-5 transition last:border-b-0 hover:bg-canvas-soft/30 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,.85fr)_minmax(0,.7fr)_minmax(0,1.2fr)] xl:items-center xl:px-6">
            <div className="col-span-2 min-w-0 xl:col-span-1">
              <h2 className="break-words text-base font-semibold leading-6 text-ink">{request.patient?.name ?? "Patient"}</h2>
              <p className="mt-1 break-words text-sm text-ink-soft">{medicalRequestName(request)}</p>
              {request.refundRequestedAt ? <p className="mt-1 text-xs font-semibold text-pending-800">{request.refundCompletedAt ? "Refund recorded" : "Hospital refund pending"}</p> : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {request.status !== "PENDING" ? <StatusBadge kind="medicalRequest" status={request.status} label={deliveryStatus(request)} className="normal-case" /> : null}
                <span className="text-xs text-ink-soft">{dateLabel(request.createdAt)}</span>
              </div>
            </div>
            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium text-ink-soft xl:hidden">Delivery</p>
              <div className="flex items-start gap-2 text-sm font-medium text-ink"><LineIcon name={pickup ? "folder" : "mailbox"} className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" /><span>{pickup ? "Hospital copy" : "Online copy"}</span></div>
              <p className="mt-1 text-xs leading-5 text-ink-soft">{pickup ? "Pick it up at the hospital" : request.status === "RELEASED" ? "Delivered to the patient's account" : "Sends automatically after preparation and verified payment."}</p>
            </div>
            <div className="min-w-0">
              <p className="mb-2 text-xs font-medium text-ink-soft xl:hidden">Payment</p>
              <StatusBadge kind="payment" status={request.payment?.status ?? "UNPAID"} label={paid ? "Paid" : request.payment ? formatLabel(request.payment.status) : "Not yet billed"} className="normal-case" />
              <p className="mt-1.5 text-sm font-semibold tabular-nums text-ink">{request.payment ? amountLabel(request.payment.amountDue) : <span className="text-xs font-normal text-ink-soft">Bill not prepared</span>}</p>
            </div>
            <div className="col-span-2 flex min-w-0 flex-col items-start gap-2 border-t border-hairline pt-4 xl:col-span-1 xl:items-end xl:border-0 xl:pt-0">
              <div className="flex w-full flex-wrap gap-2 xl:justify-end">
                {activeStatuses.has(request.status) && !paid ? <Link to="/secretary/payments" className={ready ? primaryClass : actionClass}>Open payments</Link> : null}
                {ready && paid && !pickup ? <button type="button" disabled={Boolean(updatingId) || request.patient?.hasOnlineAccount === false} onClick={() => fulfill(request, "SEND_ONLINE")} className={primaryClass}>{updatingId === request.id ? "Sending..." : "Retry sending"}</button> : null}
                {printable && pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => openDocument(request, true)} className={actionClass}>{certificate ? "Print certificate" : "Print document"}</button> : null}
                {ready && paid && pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => { setCompletionTarget(request); setCompletionError(""); }} className={primaryClass}>Mark as completed</button> : null}
                {prepared && paid && !pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => openDocument(request)} className={actionClass}>View copy</button> : null}
              </div>
              {ready && !paid ? <p className="max-w-xs text-xs leading-5 text-ink-soft xl:text-right">Payment is needed before delivery.</p> : ready && paid && !pickup && request.patient?.hasOnlineAccount === false ? <p className="max-w-xs text-xs leading-5 text-danger-700 xl:text-right">A connected patient account is needed.</p> : null}
              <button type="button" disabled={Boolean(updatingId)} onClick={() => { setDetailsId(request.id); setRejectingId(""); setRejectionReason(""); }} className="rounded-md py-1 text-xs font-semibold text-brand-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50">View details <span aria-hidden="true" className="ml-1">&rarr;</span></button>
            </div>
          </article>;
        })}
      </div>
      {!loading && visibleRequests.length > 0 ? <Pager page={currentPage} pageCount={pageCount} itemName="requests"
        hasPrevious={!updatingId && currentPage > 1} hasNext={!updatingId && currentPage < pageCount}
        onPrevious={() => setPage(currentPage - 1)} onNext={() => setPage(currentPage + 1)}
        className="border-t border-hairline px-5 py-3 sm:px-6" /> : null}
    </section>
    {detailsRequest ? <FormDialog open onClose={closeDetails} closeDisabled={Boolean(updatingId)} title="Request details" description={detailsRequest.patient?.name ?? "Patient"} maxWidthClassName="max-w-2xl" scrollBody footer={<div className="flex justify-end"><button type="button" disabled={Boolean(updatingId)} onClick={closeDetails} className="quiet-action">Close details</button></div>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-ink">{medicalRequestName(detailsRequest)}</h3>
        {detailsRequest.status !== "PENDING" ? <StatusBadge kind="medicalRequest" status={detailsRequest.status} label={deliveryStatus(detailsRequest)} className="normal-case" /> : null}
      </div>
      <dl className="mt-5 grid gap-x-6 gap-y-5 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-ink-soft">Purpose</dt><dd className="mt-1.5 whitespace-pre-wrap break-words font-medium text-ink">{detailsRequest.purpose}</dd></div>
        <div><dt className="text-xs text-ink-soft">Delivery</dt><dd className="mt-1.5 text-ink">{medicalRequestDeliveryLabel(detailsRequest.deliveryMethod)}</dd></div>
        <div><dt className="text-xs text-ink-soft">Contact number</dt><dd className="mt-1.5 text-ink">{detailsRequest.patient?.contactNumber || "Not recorded"}</dd></div>
        <div><dt className="text-xs text-ink-soft">Email address</dt><dd className="mt-1.5 break-all text-ink">{detailsRequest.patient?.email || "No connected email"}</dd></div>
        <div><dt className="text-xs text-ink-soft">Related visit</dt><dd className="mt-1.5 leading-6 text-ink">{detailsRequest.appointment ? <>{dateLabel(detailsRequest.appointment.appointmentDate)}<br />{detailsRequest.appointment.startTime}{detailsRequest.appointment.endTime ? ` – ${detailsRequest.appointment.endTime}` : ""}</> : "No linked visit"}</dd></div>
        <div><dt className="text-xs text-ink-soft">Requested</dt><dd className="mt-1.5 text-ink">{dateLabel(detailsRequest.createdAt, true)}</dd></div>
        <div><dt className="text-xs text-ink-soft">Document payment</dt><dd className="mt-1.5 text-ink"><StatusBadge kind="payment" status={detailsRequest.payment?.status ?? "UNPAID"} className="normal-case" />{detailsRequest.payment ? <span className="ml-2 whitespace-nowrap font-semibold">{amountLabel(detailsRequest.payment.amountDue)}</span> : null}</dd></div>
        {detailsRequest.completedAt ? <div><dt className="text-xs text-ink-soft">{detailsRequest.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent to patient"}</dt><dd className="mt-1.5 text-ink">{dateLabel(detailsRequest.completedAt, true)}</dd></div> : null}
      </dl>
      {detailsRequest.details ? <div className="mt-5 border-t border-hairline pt-5"><h3 className="text-xs font-medium text-ink-soft">Additional details</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink">{detailsRequest.details}</p></div> : null}
      {detailsRequest.rejectionReason ? <div className="mt-5 rounded-xl border border-danger-100 bg-danger-50 p-4"><h3 className="text-sm font-semibold text-danger-700">Reason for rejection</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-danger-700">{detailsRequest.rejectionReason}</p></div> : null}
      {detailsRequest.refundRequestedAt ? <div className="mt-5 rounded-xl border border-hairline bg-canvas-soft p-4">
        <h3 className="text-sm font-semibold text-ink">{detailsRequest.refundCompletedAt ? "Refund recorded" : "Full hospital refund required"}</h3>
        {detailsRequest.refundCompletedAt ? <p className="mt-2 text-sm text-ink-soft">Reference: {detailsRequest.refundReference} · {dateLabel(detailsRequest.refundCompletedAt, true)}</p> : <>
          <p className="mt-2 text-sm leading-6 text-ink-soft">Return the full document payment through the hospital’s refund process first. This action records a completed refund; it does not transfer money.</p>
          <label className="mt-4 block text-sm font-medium text-ink">Refund reference<input value={refundReference} onChange={event => setRefundReference(event.target.value)} maxLength={150} className="aesthetic-input mt-1.5" /></label>
          <label className="mt-3 flex items-start gap-2 text-sm leading-6 text-ink"><input type="checkbox" checked={refundConfirmed} onChange={event => setRefundConfirmed(event.target.checked)} className="mt-1 accent-brand-700" />I confirm the hospital returned the full document payment.</label>
          <button type="button" disabled={Boolean(updatingId) || !refundConfirmed || refundReference.trim().length < 3} onClick={() => recordRefund(detailsRequest.id)} className="secondary-action mt-4">Record completed refund</button>
        </>}
      </div> : null}
      {canRejectRequest(detailsRequest) ? <div className="mt-6 border-t border-hairline pt-5">{rejectingId === detailsRequest.id ? <div><label className="block text-sm font-medium text-ink">Rejection reason<textarea rows={3} maxLength={500} value={rejectionReason} disabled={Boolean(updatingId)} onChange={(event) => setRejectionReason(event.target.value)} className="aesthetic-input mt-2 rounded-lg" /></label><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={Boolean(updatingId) || rejectionReason.trim().length < 3} onClick={() => reject(detailsRequest.id)} className="rounded-lg bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{updatingId === detailsRequest.id ? "Rejecting..." : "Confirm rejection"}</button><button type="button" disabled={Boolean(updatingId)} onClick={() => setRejectingId("")} className="quiet-action">Cancel</button></div></div> : <button type="button" disabled={Boolean(updatingId)} onClick={() => setRejectingId(detailsRequest.id)} className="rounded-lg border border-danger-200 px-3 py-2 text-sm font-semibold text-danger-700 hover:bg-danger-50">Reject</button>}</div> : null}
    </FormDialog> : null}
    <ConfirmDialog open={Boolean(completionTarget)} title="Mark as completed?" confirmLabel="Mark as completed" cancelLabel="Not yet"
      description={completionTarget ? `Confirm that the printed document has been handed to ${completionTarget.patient?.name ?? "the patient"}. Printing alone does not complete this request.` : ""}
      busy={Boolean(updatingId)} error={completionError} onCancel={() => { if (!busyRef.current) { setCompletionTarget(null); setCompletionError(""); } }} onConfirm={() => completionTarget && fulfill(completionTarget, "COMPLETE_PICKUP")} />
    {preview ? <FormDialog open onClose={closePreview} title={preview.print ? preview.request.requestType === "MEDICAL_CERTIFICATE" ? "Print certificate" : "Print document" : "Document copy"} description="Review the prepared document. Printing does not mark the request as completed." maxWidthClassName="max-w-4xl" scrollBody footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={closePreview} className="quiet-action">Close</button><a href={preview.url} target="_blank" rel="noreferrer" className="quiet-action">Open document</a><button type="button" onClick={printDocument} className="primary-action">{preview.request.requestType === "MEDICAL_CERTIFICATE" ? "Print certificate" : "Print document"}</button></div>}><iframe ref={previewFrameRef} title="Medical request document" src={preview.url} className="h-[65dvh] w-full rounded-lg border border-hairline bg-canvas-soft" /></FormDialog> : null}
  </section>;
}

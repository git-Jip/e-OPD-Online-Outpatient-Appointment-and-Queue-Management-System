import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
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
function canRejectRequest(request) {
  return ["PENDING", "IN_REVIEW"].includes(request.status) && !request.document &&
    (!request.payment || (!request.payment.isPosted && ["UNPAID", "REJECTED"].includes(request.payment.status)));
}
function deliveryStatus(request) {
  if (request.status === "RELEASED") return request.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent to patient";
  return request.status === "READY_FOR_RELEASE" ? "Ready for delivery" : undefined;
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
  const [view, setView] = useState("WORK");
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

  const activeCount = requests.filter((request) => activeStatuses.has(request.status)).length;
  const visibleRequests = useMemo(() => requests.filter((request) => view === "WORK" ? activeStatuses.has(request.status) : !activeStatuses.has(request.status)), [requests, view]);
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
      applyRequest(updated); setMessage("Medical request rejected."); setRejectingId(""); setRejectionReason("");
    } catch (requestError) { if (mountedRef.current) setError(getApiError(requestError)); }
    finally { endAction(); }
  }

  return <section className="space-y-5">
    <PageHeader title="Medical requests" description="Handle payment and delivery after the doctor prepares the document."
      filters={<label className="min-w-56 text-sm font-semibold text-ink">Show<SearchableSelect value={view} disabled={Boolean(updatingId)} onChange={(event) => setView(event.target.value)} className="aesthetic-input mt-1.5 py-2.5"><option value="WORK">Active requests ({activeCount})</option><option value="HISTORY">History ({Math.max(requests.length - activeCount, 0)})</option></SearchableSelect></label>}
      meta={<span>{activeCount} active {activeCount === 1 ? "request" : "requests"}</span>} />
    {message ? <div role="status" className="status-success">{message}</div> : null}
    {error ? <div role="alert" className="status-error">{error}</div> : null}
    <div className="grid gap-4">{loading ? <div className="patient-empty-state">Loading medical requests...</div> : visibleRequests.length === 0 ? <div className="patient-empty-state">{view === "WORK" ? "No active medical requests." : "No past medical requests yet."}</div> : visibleRequests.map((request) => {
      const pickup = request.deliveryMethod === "HOSPITAL_PICKUP";
      const paid = request.payment?.status === "VERIFIED";
      const prepared = Boolean(request.document) && ["READY_FOR_RELEASE", "RELEASED"].includes(request.status);
      const ready = prepared && request.status === "READY_FOR_RELEASE";
      const printable = prepared && paid;
      const certificate = request.requestType === "MEDICAL_CERTIFICATE";
      return <article key={request.id} className="patient-card bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-sm font-semibold text-accent-700">{request.priceRule?.name ?? formatLabel(request.requestType)}</p><h2 className="mt-1 text-lg font-medium text-ink">{request.patient?.name ?? "Patient"}</h2><p className="mt-1 text-sm text-ink-soft">{request.patient?.contactNumber}{request.patient?.email ? ` | ${request.patient.email}` : ""}</p></div><StatusBadge kind="medicalRequest" size="md" status={request.status} label={deliveryStatus(request)} /></div>
        <dl className="mt-4 grid gap-4 border-y border-hairline py-4 text-sm md:grid-cols-4"><div><dt className="text-ink-soft">Purpose</dt><dd className="mt-1 text-ink">{request.purpose}</dd></div><div><dt className="text-ink-soft">Delivery</dt><dd className="mt-1 font-semibold text-ink">{medicalRequestDeliveryLabel(request.deliveryMethod)}</dd></div><div><dt className="text-ink-soft">Appointment</dt><dd className="mt-1 text-ink">{request.appointment ? `${request.appointment.appointmentDate} | ${request.appointment.startTime}${request.appointment.endTime ? ` - ${request.appointment.endTime}` : ""}` : "No appointment"}</dd></div><div><dt className="text-ink-soft">Document payment</dt><dd className="mt-1"><StatusBadge kind="payment" status={request.payment?.status ?? "UNPAID"} label={paid ? "Payment verified" : request.payment ? formatLabel(request.payment.status) : "Not yet billed"} /></dd></div></dl>
        {request.details ? <p className="mt-4 text-sm leading-6 text-ink-soft">{request.details}</p> : null}
        {request.rejectionReason ? <p className="mt-4 text-sm text-danger-700">Rejection reason: {request.rejectionReason}</p> : null}
        {request.completedAt ? <p className="mt-4 text-xs text-ink-soft">Completed {new Date(request.completedAt).toLocaleString("en-PH")}</p> : null}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {activeStatuses.has(request.status) && !paid ? <Link to="/secretary/payments" className="quiet-action">Open payments</Link> : null}
          {ready && !paid ? <p className="text-sm text-ink-soft">Verify the payment for this document before sending or printing it.</p> : null}
          {ready && paid && !pickup ? <><button type="button" disabled={Boolean(updatingId) || request.patient?.hasOnlineAccount === false} onClick={() => fulfill(request, "SEND_ONLINE")} className="primary-action disabled:opacity-50">{updatingId === request.id ? "Sending..." : "Send to patient"}</button>{request.patient?.hasOnlineAccount === false ? <p className="text-sm text-ink-soft">This patient needs a connected account for online delivery.</p> : null}</> : null}
          {printable && pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => openDocument(request, true)} className="quiet-action disabled:opacity-50">{certificate ? "Print certificate" : "Print document"}</button> : null}
          {ready && paid && pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => { setCompletionTarget(request); setCompletionError(""); }} className="primary-action disabled:opacity-50">Mark as completed</button> : null}
          {prepared && paid && !pickup ? <button type="button" disabled={Boolean(updatingId)} onClick={() => openDocument(request)} className="quiet-action disabled:opacity-50">View copy</button> : null}
          {canRejectRequest(request) ? <button type="button" disabled={Boolean(updatingId)} onClick={() => { setRejectingId(request.id); setRejectionReason(""); }} className="quiet-action border-danger-200 text-danger-700">Reject</button> : null}
        </div>
        {rejectingId === request.id && canRejectRequest(request) ? <div className="mt-4 border-t border-danger-100 pt-4"><label className="text-sm text-ink">Rejection reason<textarea rows="3" maxLength="500" value={rejectionReason} disabled={Boolean(updatingId)} onChange={(event) => setRejectionReason(event.target.value)} className="aesthetic-input mt-1" /></label><div className="mt-3 flex gap-2"><button type="button" disabled={Boolean(updatingId) || rejectionReason.trim().length < 3} onClick={() => reject(request.id)} className="rounded-lg bg-danger-600 px-4 py-2.5 text-sm text-white disabled:opacity-50">{updatingId === request.id ? "Rejecting..." : "Confirm rejection"}</button><button type="button" disabled={Boolean(updatingId)} onClick={() => setRejectingId("")} className="quiet-action">Cancel</button></div></div> : null}
      </article>;
    })}</div>
    <ConfirmDialog open={Boolean(completionTarget)} title="Mark as completed?" confirmLabel="Mark as completed" cancelLabel="Not yet"
      description={completionTarget ? `Confirm that the printed document has been handed to ${completionTarget.patient?.name ?? "the patient"}. Printing alone does not complete this request.` : ""}
      busy={Boolean(updatingId)} error={completionError} onCancel={() => { if (!busyRef.current) { setCompletionTarget(null); setCompletionError(""); } }} onConfirm={() => completionTarget && fulfill(completionTarget, "COMPLETE_PICKUP")} />
    {preview ? <FormDialog open onClose={closePreview} title={preview.print ? preview.request.requestType === "MEDICAL_CERTIFICATE" ? "Print certificate" : "Print document" : "Document copy"} description="Review the prepared document. Printing does not mark the request as completed." maxWidthClassName="max-w-4xl" scrollBody footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={closePreview} className="quiet-action">Close</button><a href={preview.url} target="_blank" rel="noreferrer" className="quiet-action">Open document</a><button type="button" onClick={printDocument} className="primary-action">{preview.request.requestType === "MEDICAL_CERTIFICATE" ? "Print certificate" : "Print document"}</button></div>}><iframe ref={previewFrameRef} title="Medical request document" src={preview.url} className="h-[65dvh] w-full rounded-lg border border-hairline bg-canvas-soft" /></FormDialog> : null}
  </section>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { PriorityRequestSummary } from "../../components/appointments/PriorityRequestSummary.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  getSecretaryPriorityRequests,
  verifySecretaryPriorityRequest,
} from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import { formatClinicTime } from "../../utils/weeklySchedule.js";

const categoryLabels = {
  PREGNANT: "Pregnant",
  SENIOR_CITIZEN: "Senior citizen",
  PERSON_WITH_DISABILITY: "Person with disability",
};

function visitContext(request) {
  if (request.appointment?.bookingPath === "APPOINTMENT") {
    return {
      label: "By appointment",
      detail: `${formatClinicTime(request.appointment.startTime)} – ${formatClinicTime(request.appointment.endTime)}`,
    };
  }
  return {
    label: "By schedule",
    detail: request.queue ? `Queue #${request.queue.queueNumber}` : "Awaiting queue assignment",
  };
}

function unavailableReason(request) {
  return request.queue?.status === "SERVING" || request.appointment?.status === "IN_CONSULTATION"
    ? "The patient is already in consultation."
    : "This visit is no longer available for verification.";
}

function reviewedAtLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" })
    : null;
}

function requestDateLabel(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric" })
    : "—";
}

export function SecretaryPriorityPage() {
  const [requests, setRequests] = useState([]);
  const [clinicDate, setClinicDate] = useState(getHospitalDateText);
  const [tab, setTab] = useState("PENDING");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [verificationNote, setVerificationNote] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [savingDecision, setSavingDecision] = useState("");
  const activeDateRef = useRef(clinicDate);
  const loadSequenceRef = useRef(0);
  const reviewInFlightRef = useRef(false);

  const loadRequests = useCallback(async () => {
    const date = getHospitalDateText();
    const sequence = ++loadSequenceRef.current;
    if (activeDateRef.current !== date) {
      activeDateRef.current = date;
      setClinicDate(date);
      setRequests([]);
      setSelectedId(null);
      setLoading(true);
    }
    setRefreshing(true);
    setLoadError("");
    try {
      const rows = await getSecretaryPriorityRequests({ date });
      if (sequence !== loadSequenceRef.current) return;
      setRequests(rows.filter((request) =>
        (request.appointment?.appointmentDate ?? request.queue?.queueDate) === date,
      ));
    } catch (requestError) {
      if (sequence === loadSequenceRef.current) setLoadError(getApiError(requestError));
    } finally {
      if (sequence === loadSequenceRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadRequests();
    const timer = window.setInterval(loadRequests, 15000);
    return () => {
      window.clearInterval(timer);
      loadSequenceRef.current += 1;
    };
  }, [loadRequests]);
  useRealtimeRefresh(loadRequests);

  const pending = requests.filter((request) => request.status === "PENDING");
  const reviewed = requests.filter((request) => request.status !== "PENDING");
  const normalizedSearch = search.trim().toLowerCase();
  const visibleRequests = (tab === "PENDING" ? pending : reviewed).filter((request) =>
    !normalizedSearch || `${request.patient.name} ${request.patient.contactNumber ?? ""}`
      .toLowerCase().includes(normalizedSearch),
  ).sort((left, right) => String(right.requestedAt ?? "").localeCompare(String(left.requestedAt ?? "")) ||
    String(right.id).localeCompare(String(left.id)));
  const selectedRequest = requests.find((request) => request.id === selectedId);
  const selectedVisit = selectedRequest ? visitContext(selectedRequest) : null;
  const canReview = selectedRequest?.status === "PENDING" && selectedRequest.canReview;

  function openRequest(request) {
    setSelectedId(request.id);
    setVerificationNote(request.verificationNote ?? "");
    setReviewError("");
  }

  function closeReview() {
    if (reviewInFlightRef.current) return;
    setSelectedId(null);
    setReviewError("");
  }

  async function review(decision) {
    if (!canReview || reviewInFlightRef.current) return;
    const request = selectedRequest;
    reviewInFlightRef.current = true;
    setSavingDecision(decision);
    setReviewError("");
    setMessage("");
    try {
      await verifySecretaryPriorityRequest(request.id, {
        status: decision,
        verificationNote: verificationNote.trim(),
      });
      setRequests((current) => current.map((row) => row.id === request.id
        ? { ...row, status: decision, canReview: false, verificationNote: verificationNote.trim() }
        : row));
      setSelectedId(null);
      setMessage(`${request.patient.name}’s priority claim ${decision === "APPROVED" ? "approved" : "rejected"}.`);
      await loadRequests();
    } catch (requestError) {
      setReviewError(getApiError(requestError));
    } finally {
      reviewInFlightRef.current = false;
      setSavingDecision("");
    }
  }

  return (
    <section className="space-y-5">
      <div className="admin-hero-card">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-(--hero-eyebrow)">Patient priority</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">Priority verification</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-(--hero-body)">Review priority claims for today’s appointments and clinic queue.</p>
          </div>
        </div>
      </div>

      {message ? <div role="status" className="status-success">{message}</div> : null}
      {loadError ? <div role="alert" className="status-error">{loadError}</div> : null}

      <div className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div role="tablist" aria-label="Priority claims" className="inline-flex gap-1 rounded-xl bg-canvas-muted p-1">
            {[
              { value: "PENDING", label: "Pending", count: pending.length },
              { value: "REVIEWED", label: "Reviewed", count: reviewed.length },
            ].map((item) => (
              <button
                key={item.value}
                id={`priority-tab-${item.value}`}
                role="tab"
                type="button"
                aria-selected={tab === item.value}
                aria-controls="priority-claims-panel"
                tabIndex={tab === item.value ? 0 : -1}
                onClick={() => setTab(item.value)}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const nextTab = event.key === "Home" ? "PENDING" : event.key === "End" ? "REVIEWED" : item.value === "PENDING" ? "REVIEWED" : "PENDING";
                  setTab(nextTab);
                  document.getElementById(`priority-tab-${nextTab}`)?.focus();
                }}
                className={`flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${tab === item.value ? "bg-white text-brand-800 shadow-sm" : "text-ink-soft hover:text-ink"}`}
              >
                {item.label}
                <span className={`min-w-5 rounded-md px-1.5 py-0.5 text-center text-xs ${tab === item.value ? "bg-brand-50 text-brand-800" : "bg-white/70 text-ink-soft"}`}>{loading ? "–" : item.count}</span>
              </button>
            ))}
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-64">
              <span className="sr-only">Search patients</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft">
                <circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.8" />
                <path d="m16 16 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search patients" className="aesthetic-input min-h-11 py-2.5 pl-9 text-sm" />
            </label>
            <button type="button" onClick={loadRequests} disabled={refreshing} className="quiet-action min-h-11 shrink-0 px-4 py-2.5 text-sm disabled:opacity-50">{refreshing && !loading ? "Refreshing…" : "Refresh"}</button>
          </div>
        </div>

        <div role="tabpanel" id="priority-claims-panel" aria-labelledby={`priority-tab-${tab}`} aria-busy={loading}>
          {loading ? (
            <div role="status" className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-sm text-ink-soft">
              <span aria-hidden="true" className="h-7 w-7 animate-spin rounded-full border-2 border-brand-100 border-t-brand-700 motion-reduce:animate-none" />
              Loading priority claims…
            </div>
          ) : loadError && requests.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-canvas-muted text-ink-soft"><LineIcon name="clipboard" className="h-6 w-6" /></span>
              <h2 className="mt-4 text-base font-semibold text-ink">Unable to load priority claims</h2>
              <p className="mt-1 max-w-md text-sm leading-6 text-ink-soft">Try again to see patients and their verification status.</p>
              <button type="button" onClick={loadRequests} disabled={refreshing} className="quiet-action mt-5 disabled:opacity-50">Try again</button>
            </div>
          ) : visibleRequests.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700"><LineIcon name={normalizedSearch ? "users" : "shield"} className="h-6 w-6" /></span>
              <h2 className="mt-4 text-base font-semibold text-ink">{normalizedSearch ? "No matching patients" : tab === "PENDING" ? "No pending priority claims" : "No reviewed claims yet"}</h2>
              <p className="mt-1 max-w-md text-sm leading-6 text-ink-soft">{normalizedSearch ? "Try another name or contact number." : tab === "PENDING" ? "Priority claims for clinic visits will appear here." : "Approved or rejected claims will appear here."}</p>
              {normalizedSearch ? <button type="button" onClick={() => setSearch("")} className="quiet-action mt-5">Clear search</button> : null}
            </div>
          ) : (
            <>
              <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.4fr)_8rem_minmax(0,1fr)_minmax(0,1fr)_10rem] gap-5 border-b border-hairline bg-canvas-soft px-6 py-3 text-xs font-semibold uppercase tracking-wide text-ink-soft lg:grid">
                <span>Patient</span><span>Request date</span><span>Priority category</span><span>Visit details</span><span>Verification</span>
              </div>
              <div className="divide-y divide-hairline">
                {visibleRequests.map((request) => {
                  const visit = visitContext(request);
                  return (
                    <article key={request.id} className="grid gap-4 px-5 py-5 transition hover:bg-canvas-soft/60 sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,1.4fr)_8rem_minmax(0,1fr)_minmax(0,1fr)_10rem] lg:items-center lg:gap-5">
                      <div className="min-w-0">
                        <h2 className="break-words text-base font-semibold text-ink">{request.patient.name}</h2>
                        <p className="mt-1 text-sm text-ink-soft">{request.patient.contactNumber || "No contact number"}</p>
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-medium text-ink-soft lg:hidden">Request date</p>
                        <time dateTime={request.requestedAt || undefined} className="text-sm text-ink">{requestDateLabel(request.requestedAt)}</time>
                      </div>
                      <div>
                        <p className="mb-1 text-xs font-medium text-ink-soft lg:hidden">Priority category</p>
                        <p className="text-sm font-medium text-ink">{categoryLabels[request.category] ?? request.category}</p>
                      </div>
                      <div>
                        <p className="text-sm font-medium text-ink">{visit.label}</p>
                        <p className="mt-1 text-sm text-ink-soft">{visit.detail}</p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start lg:flex-col lg:items-start lg:gap-2.5">
                        <StatusBadge kind={request.status === "PENDING" && !request.canReview ? "appointment" : "priority"} status={request.status === "PENDING" && !request.canReview ? "EXPIRED" : request.status} label={request.status === "PENDING" ? request.canReview ? "Pending review" : "Not verified" : request.status === "APPROVED" ? "Approved" : "Not approved"} />
                        {request.status === "PENDING" && !request.canReview ? (
                          <p className="max-w-56 text-xs leading-5 text-ink-soft">{unavailableReason(request)}</p>
                        ) : (
                          <button type="button" onClick={() => openRequest(request)} aria-haspopup="dialog" className={`min-h-10 px-4 py-2 text-sm ${request.status === "PENDING" ? "primary-action" : "quiet-action"}`}>{request.status === "PENDING" ? "Review" : "View details"}</button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="border-t border-hairline bg-canvas-soft px-5 py-3 text-xs text-ink-soft sm:px-6">{visibleRequests.length} {visibleRequests.length === 1 ? "claim" : "claims"}{normalizedSearch ? " matching your search" : ""}</div>
            </>
          )}
        </div>
      </div>

      <div className="flex items-start gap-3 px-1 text-sm leading-6 text-ink-soft">
        <LineIcon name="shield" className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
        <p>Verify the patient’s physical ID or maternal record at the clinic before approving. A supporting upload is optional.</p>
      </div>

      <FormDialog
        open={Boolean(selectedRequest)}
        onClose={closeReview}
        closeDisabled={Boolean(savingDecision)}
        title={selectedRequest?.status === "PENDING" ? "Review priority claim" : "Priority claim details"}
        description={selectedRequest ? `For ${selectedRequest.patient.name} · Visit date: ${formatLongDate(clinicDate)}` : ""}
        scrollBody
        footer={selectedRequest ? (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
            <button type="button" onClick={closeReview} disabled={Boolean(savingDecision)} className={`quiet-action disabled:opacity-50 ${canReview ? "" : "col-span-2"}`}>{canReview ? "Cancel" : "Close"}</button>
            {canReview ? (
              <>
                <button type="button" onClick={() => review("REJECTED")} disabled={Boolean(savingDecision)} className="quiet-action border-danger-200 text-danger-700 disabled:opacity-50">{savingDecision === "REJECTED" ? "Rejecting…" : "Reject claim"}</button>
                <button type="button" onClick={() => review("APPROVED")} disabled={Boolean(savingDecision)} className="primary-action col-span-2 disabled:opacity-50">{savingDecision === "APPROVED" ? "Approving…" : "Approve priority"}</button>
              </>
            ) : null}
          </div>
        ) : null}
      >
        {selectedRequest ? (
          <div className="space-y-5">
            <div className="rounded-xl border border-hairline bg-canvas-soft p-4">
              <p className="text-base font-semibold text-ink">{selectedRequest.patient.name}</p>
              <p className="mt-1 text-sm text-ink-soft">{selectedRequest.patient.contactNumber || "No contact number"}</p>
              <p className="mt-3 text-sm text-ink"><span className="font-semibold">{selectedVisit.label}</span> · {selectedVisit.detail}</p>
              <PriorityRequestSummary priority={selectedRequest} canView />
            </div>
            {canReview ? (
              <>
                <p className="text-sm leading-6 text-ink-soft">Confirm eligibility using the patient’s physical ID or maternal record. Your decision applies to this visit.</p>
                <label className="block text-sm font-semibold text-ink">
                  Verification note <span className="font-normal text-ink-soft">(optional)</span>
                  <textarea value={verificationNote} onChange={(event) => setVerificationNote(event.target.value)} maxLength={500} rows={3} disabled={Boolean(savingDecision)} placeholder="Add any relevant verification details" className="aesthetic-input mt-2 resize-y text-sm font-normal disabled:opacity-60" />
                  <span aria-hidden="true" className="mt-1.5 block text-right text-xs font-normal text-ink-soft">{verificationNote.length}/500</span>
                </label>
              </>
            ) : (
              <>
                {selectedRequest.status === "PENDING" ? <p className="text-sm leading-6 text-ink-soft">{unavailableReason(selectedRequest)}</p> : null}
                {reviewedAtLabel(selectedRequest.verifiedAt) ? <p className="text-sm text-ink-soft">Reviewed {reviewedAtLabel(selectedRequest.verifiedAt)}</p> : null}
                {selectedRequest.verificationNote ? <div><p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Verification note</p><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink">{selectedRequest.verificationNote}</p></div> : null}
              </>
            )}
            {reviewError ? <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm leading-6 text-danger-700">{reviewError}</p> : null}
            {savingDecision ? <p role="status" className="text-sm text-ink-soft">Saving your decision…</p> : null}
          </div>
        ) : null}
      </FormDialog>
    </section>
  );
}

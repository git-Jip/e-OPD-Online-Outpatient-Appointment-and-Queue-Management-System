import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import {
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

export function SecretaryMedicalRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState("WORK");
  const [rejectingId, setRejectingId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [updatingId, setUpdatingId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadRequests = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const result = await getSecretaryMedicalRequests();
      setRequests(result.requests);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useRealtimeRefresh(() => loadRequests({ silent: true }));

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") loadRequests({ silent: true });
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [loadRequests]);

  const activeCount = requests.filter((request) => activeStatuses.has(request.status)).length;
  const visibleRequests = useMemo(
    () => requests.filter((request) => view === "WORK" ? activeStatuses.has(request.status) : !activeStatuses.has(request.status)),
    [requests, view],
  );

  async function reject(requestId) {
    setUpdatingId(requestId);
    setError("");
    setMessage("");
    try {
      await reviewSecretaryMedicalRequest(requestId, {
        status: "REJECTED",
        rejectionReason,
      });
      setMessage("Medical request rejected.");
      setRejectingId("");
      setRejectionReason("");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Medical requests"
        description="Track requests for your assigned doctor. New requests go straight to document preparation."
        filters={
          <label className="min-w-56 text-sm font-semibold text-ink">
            Show
            <SearchableSelect
              value={view}
              onChange={(event) => setView(event.target.value)}
              className="aesthetic-input mt-1.5 py-2.5"
            >
              <option value="WORK">Active requests ({activeCount})</option>
              <option value="HISTORY">History ({Math.max(requests.length - activeCount, 0)})</option>
            </SearchableSelect>
          </label>
        }
        meta={
          <span>
            {activeCount} active {activeCount === 1 ? "request" : "requests"}
          </span>
        }
      />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-4">
        {loading ? (
          <div className="patient-empty-state">Loading medical requests...</div>
        ) : visibleRequests.length === 0 ? (
          <div className="patient-empty-state">{view === "WORK" ? "No active medical requests." : "No past medical requests yet."}</div>
        ) : visibleRequests.map((request) => (
          <article key={request.id} className="patient-card bg-white">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-accent-700">{request.priceRule?.name ?? formatLabel(request.requestType)}</p>
                <h2 className="mt-1 text-lg font-medium text-ink">{request.patient?.name ?? "Patient"}</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  {request.patient?.contactNumber}{request.patient?.email ? ` | ${request.patient.email}` : ""}
                </p>
              </div>
              <StatusBadge kind="medicalRequest" size="md" status={request.status} />
            </div>

            <dl className="mt-4 grid gap-4 border-y border-hairline py-4 text-sm md:grid-cols-3">
              <div><dt className="text-ink-soft">Purpose</dt><dd className="mt-1 text-ink">{request.purpose}</dd></div>
              <div><dt className="text-ink-soft">Delivery</dt><dd className="mt-1 font-semibold text-ink">{medicalRequestDeliveryLabel(request.deliveryMethod)}</dd></div>
              <div><dt className="text-ink-soft">Appointment</dt><dd className="mt-1 text-ink">{request.appointment ? `${request.appointment.appointmentDate} | ${request.appointment.startTime}${request.appointment.endTime ? ` - ${request.appointment.endTime}` : ""}` : "No appointment"}</dd></div>
            </dl>

            {request.details ? <p className="mt-4 text-sm leading-6 text-ink-soft">{request.details}</p> : null}
            {request.rejectionReason ? <p className="mt-4 text-sm text-danger-700">Rejection reason: {request.rejectionReason}</p> : null}

            {canRejectRequest(request) ? (
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" disabled={updatingId === request.id} onClick={() => { setRejectingId(request.id); setRejectionReason(""); }} className="quiet-action border-danger-200 text-danger-700">Reject</button>
              </div>
            ) : null}

            {rejectingId === request.id && canRejectRequest(request) ? (
              <div className="mt-4 border-t border-danger-100 pt-4">
                <label className="text-sm text-ink">
                  Rejection reason
                  <textarea rows="3" maxLength="500" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="aesthetic-input mt-1" />
                </label>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={updatingId === request.id || rejectionReason.trim().length < 3} onClick={() => reject(request.id)} className="rounded-lg bg-danger-600 px-4 py-2.5 text-sm text-white disabled:opacity-50">{updatingId === request.id ? "Rejecting..." : "Confirm rejection"}</button>
                  <button type="button" onClick={() => setRejectingId("")} className="quiet-action">Cancel</button>
                </div>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

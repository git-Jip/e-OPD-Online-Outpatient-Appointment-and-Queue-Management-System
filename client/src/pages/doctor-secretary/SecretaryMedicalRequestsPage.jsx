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

export function SecretaryMedicalRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState("PENDING");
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

  const pendingCount = requests.filter((request) => request.status === "PENDING").length;
  const visibleRequests = useMemo(
    () => requests.filter((request) => view === "PENDING" ? request.status === "PENDING" : request.status !== "PENDING"),
    [requests, view],
  );

  async function review(requestId, status) {
    setUpdatingId(requestId);
    setError("");
    setMessage("");
    try {
      await reviewSecretaryMedicalRequest(requestId, {
        status,
        rejectionReason: status === "REJECTED" ? rejectionReason : "",
      });
      setMessage(status === "IN_REVIEW" ? "Request approved and sent to the doctor for preparation." : "Medical request rejected.");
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
        title="Medical request review"
        description="Approve valid patient requests for the assigned doctor, or reject them with a clear reason."
        filters={
          <label className="min-w-56 text-sm font-semibold text-ink">
            Show
            <SearchableSelect
              value={view}
              onChange={(event) => setView(event.target.value)}
              className="aesthetic-input mt-1.5 py-2.5"
            >
              <option value="PENDING">Needs review ({pendingCount})</option>
              <option value="HISTORY">Processed ({Math.max(requests.length - pendingCount, 0)})</option>
            </SearchableSelect>
          </label>
        }
        meta={
          <span>
            {pendingCount} {pendingCount === 1 ? "request needs" : "requests need"} review
          </span>
        }
      />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-4">
        {loading ? (
          <div className="patient-empty-state">Loading medical requests...</div>
        ) : visibleRequests.length === 0 ? (
          <div className="patient-empty-state">{view === "PENDING" ? "No medical requests need review." : "No processed medical requests yet."}</div>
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
              <StatusBadge kind="medicalRequest" label={formatLabel(request.status)} size="md" status={request.status} />
            </div>

            <dl className="mt-4 grid gap-4 border-y border-hairline py-4 text-sm md:grid-cols-3">
              <div><dt className="text-ink-soft">Purpose</dt><dd className="mt-1 text-ink">{request.purpose}</dd></div>
              <div><dt className="text-ink-soft">Delivery</dt><dd className="mt-1 font-semibold text-ink">{medicalRequestDeliveryLabel(request.deliveryMethod)}</dd></div>
              <div><dt className="text-ink-soft">Appointment</dt><dd className="mt-1 text-ink">{request.appointment ? `${request.appointment.appointmentDate} | ${request.appointment.startTime}${request.appointment.endTime ? ` - ${request.appointment.endTime}` : ""}` : "No appointment"}</dd></div>
            </dl>

            {request.details ? <p className="mt-4 text-sm leading-6 text-ink-soft">{request.details}</p> : null}
            {request.rejectionReason ? <p className="mt-4 text-sm text-danger-700">Rejection reason: {request.rejectionReason}</p> : null}

            {request.status === "PENDING" ? (
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" disabled={updatingId === request.id} onClick={() => review(request.id, "IN_REVIEW")} className="primary-action">
                  {updatingId === request.id ? "Approving..." : "Approve"}
                </button>
                <button type="button" onClick={() => { setRejectingId(request.id); setRejectionReason(""); }} className="quiet-action border-danger-200 text-danger-700">Reject</button>
              </div>
            ) : null}

            {rejectingId === request.id ? (
              <div className="mt-4 border-t border-danger-100 pt-4">
                <label className="text-sm text-ink">
                  Rejection reason
                  <textarea rows="3" maxLength="500" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="aesthetic-input mt-1" />
                </label>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={updatingId === request.id || rejectionReason.trim().length < 3} onClick={() => review(request.id, "REJECTED")} className="rounded-lg bg-danger-600 px-4 py-2.5 text-sm text-white disabled:opacity-50">Confirm rejection</button>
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

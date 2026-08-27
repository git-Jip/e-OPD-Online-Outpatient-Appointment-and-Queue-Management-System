import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getSecretaryMedicalRequests,
  reviewSecretaryMedicalRequest,
} from "../../services/doctorModuleService.js";

function formatLabel(value) {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    IN_REVIEW: "border-blue-200 bg-blue-50 text-blue-800",
    READY_FOR_RELEASE: "border-emerald-200 bg-emerald-50 text-emerald-800",
    RELEASED: "border-cyan-200 bg-cyan-50 text-cyan-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    CANCELLED: "border-slate-200 bg-slate-100 text-slate-600",
  };
  return tones[status] ?? tones.CANCELLED;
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
      <div className="secretary-hero-card">
        <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">Doctor secretary</p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-slate-950">Medical request review</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              Approve valid patient requests for the assigned doctor, or reject them with a clear reason.
            </p>
          </div>
          <label className="min-w-56 text-sm text-slate-600">
            Show
            <select value={view} onChange={(event) => setView(event.target.value)} className="aesthetic-input mt-1 rounded-lg">
              <option value="PENDING">Needs review ({pendingCount})</option>
              <option value="HISTORY">Processed ({Math.max(requests.length - pendingCount, 0)})</option>
            </select>
          </label>
        </div>
      </div>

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
                <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">{formatLabel(request.requestType)}</p>
                <h2 className="mt-1 text-lg font-medium text-slate-950">{request.patient?.name ?? "Patient"}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {request.patient?.contactNumber}{request.patient?.email ? ` | ${request.patient.email}` : ""}
                </p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs uppercase ${statusTone(request.status)}`}>{formatLabel(request.status)}</span>
            </div>

            <dl className="mt-4 grid gap-4 border-y border-slate-100 py-4 text-sm md:grid-cols-3">
              <div><dt className="text-slate-500">Purpose</dt><dd className="mt-1 text-slate-950">{request.purpose}</dd></div>
              <div><dt className="text-slate-500">Preferred release</dt><dd className="mt-1 text-slate-950">{request.preferredDate || "No date set"}</dd></div>
              <div><dt className="text-slate-500">Appointment</dt><dd className="mt-1 text-slate-950">{request.appointment ? `${request.appointment.appointmentDate} | ${request.appointment.startTime}${request.appointment.endTime ? ` - ${request.appointment.endTime}` : ""}` : "No appointment"}</dd></div>
            </dl>

            {request.details ? <p className="mt-4 text-sm leading-6 text-slate-600">{request.details}</p> : null}
            {request.rejectionReason ? <p className="mt-4 text-sm text-red-700">Rejection reason: {request.rejectionReason}</p> : null}

            {request.status === "PENDING" ? (
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" disabled={updatingId === request.id} onClick={() => review(request.id, "IN_REVIEW")} className="primary-action">
                  {updatingId === request.id ? "Approving..." : "Approve"}
                </button>
                <button type="button" onClick={() => { setRejectingId(request.id); setRejectionReason(""); }} className="quiet-action border-red-200 text-red-700">Reject</button>
              </div>
            ) : null}

            {rejectingId === request.id ? (
              <div className="mt-4 border-t border-red-100 pt-4">
                <label className="text-sm text-slate-700">
                  Rejection reason
                  <textarea rows="3" maxLength="500" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} className="aesthetic-input mt-1" />
                </label>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={updatingId === request.id || rejectionReason.trim().length < 3} onClick={() => review(request.id, "REJECTED")} className="rounded-lg bg-red-600 px-4 py-2.5 text-sm text-white disabled:opacity-50">Confirm rejection</button>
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

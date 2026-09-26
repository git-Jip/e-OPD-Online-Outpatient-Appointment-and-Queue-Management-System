import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { getApiError } from "../../services/api.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getSecretaryPriorityRequests,
  verifySecretaryPriorityRequest,
} from "../../services/doctorModuleService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

export function SecretaryPriorityPage() {
  const [requests, setRequests] = useState([]);
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState("PENDING");
  const [notes, setNotes] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadRequests = useCallback(async () => {
    setError("");
    try {
      setRequests(
        await getSecretaryPriorityRequests({
          date,
          ...(status ? { status } : {}),
        }),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, status]);

  useEffect(() => {
    loadRequests();
    const timer = window.setInterval(loadRequests, 15000);
    return () => window.clearInterval(timer);
  }, [loadRequests]);
  useRealtimeRefresh(loadRequests);

  async function review(requestId, decision) {
    setError("");
    setMessage("");
    try {
      await verifySecretaryPriorityRequest(requestId, {
        status: decision,
        verificationNote: notes[requestId] ?? "",
      });
      setMessage(`Priority request ${decision.toLowerCase()}.`);
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <PageHeader
        title="Priority verification"
        description="Review senior citizen, PWD, and pregnancy priority claims for the assigned doctor's queue."
        filters={
          <>
            <label className="min-w-48 text-sm font-bold text-slate-700">
              Queue date
              <input
                type="date"
                value={date}
                max={today}
                onChange={(event) => setDate(event.target.value || today)}
                className="aesthetic-input mt-1.5 py-2.5"
              />
            </label>
            <label className="min-w-48 text-sm font-bold text-slate-700">
              Request status
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="aesthetic-input mt-1.5 py-2.5"
              >
                <option value="">All requests</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </label>
          </>
        }
        meta={
          <span>
            {requests.length} {requests.length === 1 ? "request" : "requests"}
          </span>
        }
      />

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-5 divide-y divide-slate-100 overflow-hidden rounded-xl border border-brand-100 bg-white shadow-sm shadow-brand-950/5">
        {requests.length === 0 ? (
          <div className="patient-empty-state m-5">
            No priority requests match this date and status.
          </div>
        ) : (
          requests.map((request) => (
            <article key={request.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-black text-ink">
                    {request.patient.name}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-500">
                    {request.patient.contactNumber}
                  </p>
                  <p className="mt-3 text-sm font-black text-pending-800">
                    {request.category.replaceAll("_", " ")}
                  </p>
                  {request.queue ? (
                    <p className="mt-1 text-sm text-slate-600">
                      Queue #{request.queue.queueNumber} | {request.queue.queueDate}
                    </p>
                  ) : null}
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-black uppercase text-slate-600">
                  {request.status === "PENDING" && !request.canReview
                    ? "Not verified"
                    : request.status}
                </span>
              </div>

              {request.status === "PENDING" && !request.canReview ? (
                <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-600">
                  {request.queue?.queueDate === today
                    ? "Not verified – the patient is no longer waiting."
                    : "Not verified – this visit has ended."}
                </p>
              ) : request.status === "PENDING" ? (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <label className="text-sm font-bold text-slate-700">
                    Verification note
                    <textarea
                      rows="2"
                      value={notes[request.id] ?? ""}
                      onChange={(event) =>
                        setNotes((current) => ({
                          ...current,
                          [request.id]: event.target.value,
                        }))
                      }
                      placeholder="Record the ID or evidence checked"
                      className="aesthetic-input mt-2"
                    />
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => review(request.id, "APPROVED")}
                      className="rounded-lg bg-success-700 px-4 py-2 text-sm font-black text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={(notes[request.id]?.trim().length ?? 0) < 3}
                      onClick={() => review(request.id, "REJECTED")}
                      className="rounded-lg border border-danger-300 px-4 py-2 text-sm font-black text-danger-600 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ) : request.verificationNote ? (
                <p className="mt-3 border-t border-slate-100 pt-3 text-sm text-slate-600">
                  Note: {request.verificationNote}
                </p>
              ) : null}
            </article>
          ))
        )}
      </div>
    </section>
  );
}

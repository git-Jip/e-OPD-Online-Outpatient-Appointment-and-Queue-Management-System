import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getPriorityRequests,
  verifyPriorityRequest,
} from "../../services/staffService.js";

export function PriorityVerificationPage() {
  const [requests, setRequests] = useState([]);
  const [status, setStatus] = useState("PENDING");
  const [notes, setNotes] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadRequests = useCallback(async () => {
    setError("");
    try {
      setRequests(
        await getPriorityRequests(status ? { status } : {}),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [status]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function review(requestId, decision) {
    setError("");
    try {
      await verifyPriorityRequest(requestId, {
        status: decision,
        verificationNote: notes[requestId] ?? "",
      });
      setMessage(
        `Priority request ${decision.toLowerCase()}. Queue numbers were not automatically changed.`,
      );
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <h1 className="text-3xl font-bold text-slate-900">
        Priority verification
      </h1>
      <p className="mt-2 text-slate-600">
        Manually verify senior citizen, PWD, and pregnant patient claims before
        priority handling.
      </p>
      {message ? (
        <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">{error}</div>
      ) : null}

      <div className="mt-6 max-w-xs">
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
        >
          <option value="">All requests</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      <div className="mt-5 grid gap-4">
        {requests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No priority requests match this filter.
          </div>
        ) : (
          requests.map((request) => (
            <article
              key={request.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-bold text-slate-900">
                    {request.patient.name}
                  </p>
                  <p className="text-sm text-slate-500">
                    {request.patient.contactNumber}
                  </p>
                  <p className="mt-2 font-semibold text-amber-800">
                    {request.category.replaceAll("_", " ")}
                  </p>
                  {request.queue ? (
                    <p className="mt-1 text-sm text-slate-600">
                      Queue #{request.queue.queueNumber} |{" "}
                      {request.queue.doctor.name} | {request.queue.queueDate}
                    </p>
                  ) : null}
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">
                  {request.status}
                </span>
              </div>

              {request.status === "PENDING" ? (
                <div className="mt-4 rounded-xl bg-slate-50 p-4">
                  <label className="text-sm font-medium text-slate-700">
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
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => review(request.id, "APPROVED")}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={(notes[request.id]?.trim().length ?? 0) < 3}
                      onClick={() => review(request.id, "REJECTED")}
                      className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ) : request.verificationNote ? (
                <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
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

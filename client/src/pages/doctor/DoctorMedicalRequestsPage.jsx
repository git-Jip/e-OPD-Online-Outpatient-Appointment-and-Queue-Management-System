import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getDoctorMedicalRequests,
  releaseDoctorMedicalRequest,
  removeDoctorMedicalRequestDocument,
  uploadDoctorMedicalRequestDocument,
} from "../../services/doctorModuleService.js";

const workStatuses = new Set(["IN_REVIEW", "READY_FOR_RELEASE"]);

function label(value) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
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

function paymentTone(status) {
  const tones = {
    PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
    VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };
  return tones[status] ?? tones.UNPAID;
}

function formatFileSize(size) {
  if (!size) return "";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function formatAppointment(appointment) {
  if (!appointment) return "No appointment";
  return `${appointment.appointmentDate} | ${appointment.startTime}${
    appointment.endTime ? ` - ${appointment.endTime}` : ""
  }`;
}

function formatPaymentAmount(payment) {
  return `PHP ${Number(payment?.amountDue ?? 0).toFixed(2)}`;
}

export function DoctorMedicalRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState("WORK");
  const [expandedRequestIds, setExpandedRequestIds] = useState(() => new Set());
  const [selectedFiles, setSelectedFiles] = useState({});
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadRequests = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const result = await getDoctorMedicalRequests();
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
      if (document.visibilityState === "visible") {
        loadRequests({ silent: true });
      }
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [loadRequests]);

  const workCount = requests.filter((request) =>
    workStatuses.has(request.status),
  ).length;
  const visibleRequests = useMemo(
    () =>
      requests.filter((request) =>
        view === "WORK"
          ? workStatuses.has(request.status)
          : !workStatuses.has(request.status),
      ),
    [requests, view],
  );

  function toggleDetails(requestId) {
    setExpandedRequestIds((current) => {
      const next = new Set(current);
      if (next.has(requestId)) {
        next.delete(requestId);
      } else {
        next.add(requestId);
      }
      return next;
    });
  }

  function showDetails(requestId) {
    setExpandedRequestIds((current) => {
      const next = new Set(current);
      next.add(requestId);
      return next;
    });
  }

  async function upload(requestId) {
    const file = selectedFiles[requestId];
    if (!file) {
      setError("Choose a PDF, JPG, or PNG document before uploading.");
      return;
    }
    setBusyId(requestId);
    setError("");
    setMessage("");
    try {
      await uploadDoctorMedicalRequestDocument(requestId, file);
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setMessage("Document prepared. The patient was notified to pay.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusyId("");
    }
  }

  async function removeDocument(requestId) {
    setBusyId(requestId);
    setError("");
    setMessage("");
    try {
      await removeDoctorMedicalRequestDocument(requestId);
      setMessage("Document removed. The request returned to preparation.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusyId("");
    }
  }

  async function release(requestId) {
    setBusyId(requestId);
    setError("");
    setMessage("");
    try {
      await releaseDoctorMedicalRequest(requestId);
      setMessage("Document released to the patient.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="space-y-5">
      <div className="secretary-hero-card">
        <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">
          Doctor workspace
        </p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium tracking-tight text-slate-950">
              Medical request preparation
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              Prepare requests approved by your secretary, then release the
              document after the secretary verifies payment.
            </p>
          </div>
          <label className="min-w-56 text-sm text-slate-600">
            Show
            <select
              value={view}
              onChange={(event) => setView(event.target.value)}
              className="aesthetic-input mt-1 rounded-lg"
            >
              <option value="WORK">Needs action ({workCount})</option>
              <option value="HISTORY">
                Other requests ({Math.max(requests.length - workCount, 0)})
              </option>
            </select>
          </label>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="grid gap-3">
        {loading ? (
          <div className="patient-empty-state">Loading medical requests...</div>
        ) : visibleRequests.length === 0 ? (
          <div className="patient-empty-state">
            {view === "WORK"
              ? "No approved medical requests need action."
              : "No other medical requests yet."}
          </div>
        ) : (
          visibleRequests.map((request) => {
            const selectedFile = selectedFiles[request.id];
            const canEditDocument = workStatuses.has(request.status);
            const canRelease =
              request.status === "READY_FOR_RELEASE" &&
              request.payment?.status === "VERIFIED";
            const isExpanded = expandedRequestIds.has(request.id);
            const documentLabel = request.document
              ? "Document prepared"
              : "No document";
            const paymentStatus = request.payment?.status ?? "UNPAID";
            const paymentLabel = request.payment
              ? `${formatPaymentAmount(request.payment)} | ${label(paymentStatus)}`
              : "No payment";

            return (
              <article key={request.id} className="patient-card bg-white">
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">
                        {label(request.requestType)}
                      </p>
                      <span
                        className={`rounded-full border px-2.5 py-1 text-xs uppercase ${statusTone(
                          request.status,
                        )}`}
                      >
                        {label(request.status)}
                      </span>
                    </div>
                    <h2 className="mt-2 truncate text-lg font-medium text-slate-950">
                      {request.patient?.name ?? "Patient"}
                    </h2>
                    <p className="mt-1 truncate text-sm text-slate-500">
                      {formatAppointment(request.appointment)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                    {canEditDocument ? (
                      <button
                        type="button"
                        onClick={() => showDetails(request.id)}
                        className="quiet-action px-3 py-2"
                      >
                        {request.document ? "Replace document" : "Upload document"}
                      </button>
                    ) : null}
                    {canRelease ? (
                      <button
                        type="button"
                        disabled={busyId === request.id}
                        onClick={() => release(request.id)}
                        className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
                      >
                        {busyId === request.id ? "Working..." : "Release"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => toggleDetails(request.id)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      {isExpanded ? "Hide details" : "View details"}
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 text-sm md:grid-cols-3">
                  <div>
                    <p className="text-slate-500">Payment</p>
                    <span
                      className={`mt-1 inline-flex rounded-full border px-2.5 py-1 text-xs uppercase ${paymentTone(
                        paymentStatus,
                      )}`}
                    >
                      {paymentLabel}
                    </span>
                  </div>
                  <div>
                    <p className="text-slate-500">Document</p>
                    <p className="mt-1 truncate font-medium text-slate-950">
                      {documentLabel}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Preferred release</p>
                    <p className="mt-1 font-medium text-slate-950">
                      {request.preferredDate || "No date set"}
                    </p>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <dl className="grid gap-4 text-sm md:grid-cols-3">
                      <div>
                        <dt className="text-slate-500">Contact</dt>
                        <dd className="mt-1 text-slate-950">
                          {request.patient?.contactNumber ?? "No contact"}
                          {request.patient?.email
                            ? ` | ${request.patient.email}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Purpose</dt>
                        <dd className="mt-1 text-slate-950">
                          {request.purpose}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Appointment</dt>
                        <dd className="mt-1 text-slate-950">
                          {formatAppointment(request.appointment)}
                        </dd>
                      </div>
                    </dl>

                    {request.details ? (
                      <p className="mt-4 border-t border-slate-100 pt-4 text-sm leading-6 text-slate-600">
                        {request.details}
                      </p>
                    ) : null}

                    {request.document ? (
                      <div className="mt-4 border-t border-slate-100 pt-4 text-sm">
                        <p className="text-slate-500">Prepared document</p>
                        <p className="mt-1 font-medium text-slate-950">
                          {request.document.fileName}
                          {request.document.fileSize
                            ? ` | ${formatFileSize(request.document.fileSize)}`
                            : ""}
                        </p>
                      </div>
                    ) : null}

                    {request.payment &&
                    !canRelease &&
                    request.status === "READY_FOR_RELEASE" ? (
                      <p className="mt-4 border-t border-slate-100 pt-4 text-sm text-amber-700">
                        Waiting for patient payment and secretary verification.
                      </p>
                    ) : null}

                    {canEditDocument ? (
                      <div className="mt-4 border-t border-slate-100 pt-4">
                        <label className="block text-sm text-slate-700">
                          {request.document
                            ? "Replace document"
                            : "Upload document"}
                          <input
                            key={`${request.id}-${
                              selectedFile?.name ??
                              request.document?.uploadedAt ??
                              "empty"
                            }`}
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(event) =>
                              setSelectedFiles((current) => ({
                                ...current,
                                [request.id]: event.target.files?.[0] ?? null,
                              }))
                            }
                            className="mt-1.5 block w-full max-w-xl rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-cyan-700 file:px-3 file:py-2 file:text-white"
                          />
                        </label>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!selectedFile || busyId === request.id}
                            onClick={() => upload(request.id)}
                            className="primary-action disabled:opacity-50"
                          >
                            {busyId === request.id
                              ? "Working..."
                              : request.document
                                ? "Upload replacement"
                                : "Upload and notify patient"}
                          </button>
                          {request.document ? (
                            <button
                              type="button"
                              disabled={busyId === request.id}
                              onClick={() => removeDocument(request.id)}
                              className="quiet-action"
                            >
                              Remove document
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

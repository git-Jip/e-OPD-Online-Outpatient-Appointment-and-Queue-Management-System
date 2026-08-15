import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  getSecretaryMedicalRequests,
  removeSecretaryMedicalRequestDocument,
  reviewSecretaryMedicalRequest,
  uploadSecretaryMedicalRequestDocument,
} from "../../services/doctorModuleService.js";

const filters = [
  { label: "All", value: "" },
  { label: "Pending", value: "PENDING" },
  { label: "In review", value: "IN_REVIEW" },
  { label: "Ready", value: "READY_FOR_RELEASE" },
  { label: "Released", value: "RELEASED" },
  { label: "Rejected", value: "REJECTED" },
];

const nextActions = {
  PENDING: [
    { label: "Start review", status: "IN_REVIEW", tone: "primary" },
    { label: "Reject", status: "REJECTED", tone: "danger" },
  ],
  IN_REVIEW: [
    { label: "Mark ready", status: "READY_FOR_RELEASE", tone: "primary" },
    { label: "Reject", status: "REJECTED", tone: "danger" },
  ],
  READY_FOR_RELEASE: [
    { label: "Mark released", status: "RELEASED", tone: "success" },
  ],
};

function formatLabel(value) {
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

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

function actionClass(tone) {
  const tones = {
    primary:
      "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20 hover:from-cyan-700 hover:to-blue-800",
    success:
      "border-emerald-600 bg-emerald-600 text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700",
    danger:
      "border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100",
  };

  return tones[tone] ?? tones.primary;
}

function formatFileSize(size) {
  if (!size) {
    return "";
  }

  if (size < 1024 * 1024) {
    return `${Math.ceil(size / 1024)} KB`;
  }

  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function SummaryCard({ label, value, tone }) {
  return (
    <article className={`rounded-xl border p-4 shadow-sm ${tone}`}>
      <p className="text-xs font-black uppercase tracking-wide opacity-75">
        {label}
      </p>
      <p className="mt-1 text-3xl font-black tracking-tight">{value ?? 0}</p>
    </article>
  );
}

export function SecretaryMedicalRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [summary, setSummary] = useState({ total: 0 });
  const [status, setStatus] = useState("");
  const [activeRejectId, setActiveRejectId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState("");
  const [uploadingId, setUploadingId] = useState("");
  const [removingDocumentId, setRemovingDocumentId] = useState("");
  const [selectedFiles, setSelectedFiles] = useState({});

  const loadRequests = useCallback(async () => {
    setError("");
    setLoading(true);

    try {
      const result = await getSecretaryMedicalRequests(
        status ? { status } : {},
      );
      setRequests(result.requests);
      setSummary(result.summary);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const visibleSummary = useMemo(
    () => ({
      total: summary.total ?? 0,
      pending: summary.PENDING ?? 0,
      inReview: summary.IN_REVIEW ?? 0,
      ready: summary.READY_FOR_RELEASE ?? 0,
    }),
    [summary],
  );

  async function updateRequest(requestId, nextStatus) {
    setError("");
    setMessage("");
    setUpdatingId(requestId);

    try {
      await reviewSecretaryMedicalRequest(requestId, {
        status: nextStatus,
        rejectionReason: nextStatus === "REJECTED" ? rejectionReason : "",
      });
      setMessage(`Medical request marked ${formatLabel(nextStatus)}.`);
      setActiveRejectId("");
      setRejectionReason("");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdatingId("");
    }
  }

  async function uploadDocument(requestId) {
    const file = selectedFiles[requestId];

    if (!file) {
      setError("Choose a PDF, JPG, or PNG document before uploading.");
      return;
    }

    setError("");
    setMessage("");
    setUploadingId(requestId);

    try {
      await uploadSecretaryMedicalRequestDocument(requestId, file);
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setMessage("Document uploaded and request marked ready for release.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUploadingId("");
    }
  }

  async function removeDocument(requestId) {
    setError("");
    setMessage("");
    setRemovingDocumentId(requestId);

    try {
      await removeSecretaryMedicalRequestDocument(requestId);
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setMessage("Document removed. Request returned to in review.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setRemovingDocumentId("");
    }
  }

  return (
    <section>
      <div className="secretary-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Doctor secretary
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          Medical request review
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
          Review requests connected to your assigned doctor's appointments,
          then mark documents ready, released, or rejected.
        </p>
      </div>

      {message ? <div className="status-success mt-5">{message}</div> : null}
      {error ? <div className="status-error mt-5">{error}</div> : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Matching requests"
          value={visibleSummary.total}
          tone="border-cyan-100 bg-cyan-50/70 text-cyan-900"
        />
        <SummaryCard
          label="Pending"
          value={visibleSummary.pending}
          tone="border-amber-100 bg-amber-50/70 text-amber-900"
        />
        <SummaryCard
          label="In review"
          value={visibleSummary.inReview}
          tone="border-blue-100 bg-blue-50/70 text-blue-900"
        />
        <SummaryCard
          label="Ready"
          value={visibleSummary.ready}
          tone="border-emerald-100 bg-emerald-50/70 text-emerald-900"
        />
      </div>

      <div className="mt-5 flex flex-wrap gap-2 rounded-xl border border-cyan-100 bg-white/80 p-3 shadow-sm shadow-cyan-950/5">
        {filters.map((filter) => {
          const selected = status === filter.value;

          return (
            <button
              key={filter.value || "ALL"}
              type="button"
              onClick={() => setStatus(filter.value)}
              className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                selected
                  ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                  : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
              }`}
            >
              {filter.label}
            </button>
          );
        })}
      </div>

      <div className="mt-6 grid gap-4">
        {loading ? (
          <div className="patient-empty-state">Loading medical requests...</div>
        ) : requests.length === 0 ? (
          <div className="patient-empty-state">
            No medical requests match this view.
          </div>
        ) : (
          requests.map((request) => {
            const actions = (nextActions[request.status] ?? []).filter(
              (action) =>
                action.status !== "READY_FOR_RELEASE" || request.document,
            );
            const isRejecting = activeRejectId === request.id;
            const canUploadDocument = ["IN_REVIEW", "READY_FOR_RELEASE"].includes(
              request.status,
            );
            const canRemoveDocument =
              Boolean(request.document) &&
              ["IN_REVIEW", "READY_FOR_RELEASE"].includes(request.status);
            const selectedFile = selectedFiles[request.id];

            return (
              <article
                key={request.id}
                className="patient-card overflow-hidden bg-gradient-to-br from-white via-white to-cyan-50/45"
              >
                <span className="mb-5 block h-1 w-24 rounded-full bg-gradient-to-r from-cyan-500 to-blue-700" />
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                      {formatLabel(request.requestType)}
                    </p>
                    <h2 className="mt-1 text-xl font-black tracking-tight text-slate-950">
                      {request.patient?.name ?? "Patient"}
                    </h2>
                    <p className="mt-1 text-sm font-semibold text-slate-500">
                      {request.patient?.contactNumber}
                      {request.patient?.email
                        ? ` | ${request.patient.email}`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full border px-3 py-1 text-sm font-bold ${statusTone(request.status)}`}
                  >
                    {formatLabel(request.status)}
                  </span>
                </div>

                <dl className="mt-5 grid gap-3 rounded-xl border border-cyan-100 bg-white/85 p-4 text-sm shadow-sm shadow-cyan-900/5 md:grid-cols-3">
                  <div>
                    <dt className="font-semibold text-slate-400">Purpose</dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {request.purpose}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">
                      Preferred release
                    </dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {request.preferredDate || "No date set"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">
                      Appointment
                    </dt>
                    <dd className="mt-1 font-black text-slate-950">
                      {request.appointment
                        ? `${request.appointment.appointmentDate} | ${request.appointment.startTime}-${request.appointment.endTime}`
                        : "No appointment"}
                    </dd>
                  </div>
                </dl>

                {request.details ? (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700">
                    {request.details}
                  </div>
                ) : null}

                {request.rejectionReason ? (
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-semibold text-red-700">
                    Rejection reason: {request.rejectionReason}
                  </div>
                ) : null}

                <div className="mt-4 rounded-xl border border-cyan-100 bg-white/85 p-4 shadow-sm shadow-cyan-900/5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-black uppercase tracking-wide text-cyan-700">
                        Prepared document
                      </p>
                      {request.document ? (
                        <>
                          <p className="mt-1 font-black text-slate-950">
                            {request.document.fileName}
                          </p>
                          <p className="mt-1 text-sm text-slate-500">
                            {formatFileSize(request.document.fileSize)}
                            {request.document.uploadedAt
                              ? ` | Uploaded ${new Date(request.document.uploadedAt).toLocaleString()}`
                              : ""}
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-sm font-semibold text-slate-500">
                          No document uploaded yet.
                        </p>
                      )}
                    </div>

                    {request.status === "PENDING" ? (
                      <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                        Start review before uploading a prepared document.
                      </div>
                    ) : null}

                    {canUploadDocument ? (
                      <div className="w-full max-w-md">
                        <label className="block text-sm font-bold text-slate-700">
                          Upload PDF, JPG, or PNG
                          <input
                            key={`${request.id}-${selectedFile?.name ?? request.document?.uploadedAt ?? "empty"}`}
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(event) =>
                              setSelectedFiles((current) => ({
                                ...current,
                                [request.id]: event.target.files?.[0] ?? null,
                              }))
                            }
                            className="mt-1.5 block w-full rounded-xl border border-cyan-100 bg-cyan-50/60 px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-700 file:px-3 file:py-2 file:text-sm file:font-black file:text-white"
                          />
                        </label>
                        {selectedFile ? (
                          <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-cyan-100 bg-cyan-50/70 px-3 py-2">
                            <span className="min-w-0 truncate text-sm font-semibold text-slate-700">
                              {selectedFile.name}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedFiles((current) => ({
                                  ...current,
                                  [request.id]: null,
                                }))
                              }
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-sm font-black text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              aria-label="Cancel selected document"
                              title="Cancel selected document"
                            >
                              X
                            </button>
                          </div>
                        ) : null}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!selectedFile || uploadingId === request.id}
                            onClick={() => uploadDocument(request.id)}
                            className="primary-action flex-1 py-2.5 text-sm disabled:opacity-50"
                          >
                            {uploadingId === request.id
                              ? "Uploading..."
                              : request.document
                                ? "Upload replacement"
                                : "Upload and mark ready"}
                          </button>
                          {canRemoveDocument ? (
                            <button
                              type="button"
                              disabled={removingDocumentId === request.id}
                              onClick={() => removeDocument(request.id)}
                              className="quiet-action px-4 py-2.5 text-sm disabled:opacity-50"
                            >
                              {removingDocumentId === request.id
                                ? "Removing..."
                                : "Remove document"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                {request.reviewedAt || request.releasedAt ? (
                  <p className="mt-4 text-xs font-semibold text-slate-500">
                    {request.reviewedAt
                      ? `Reviewed ${new Date(request.reviewedAt).toLocaleString()}`
                      : ""}
                    {request.releasedAt
                      ? ` | Released ${new Date(request.releasedAt).toLocaleString()}`
                      : ""}
                  </p>
                ) : null}

                {actions.length > 0 ? (
                  <div className="mt-5 flex flex-wrap gap-2">
                    {actions.map((action) =>
                      action.status === "REJECTED" ? (
                        <button
                          key={action.status}
                          type="button"
                          onClick={() => {
                            setActiveRejectId(request.id);
                            setRejectionReason("");
                          }}
                          className={`rounded-xl border px-4 py-2.5 text-sm font-black transition ${actionClass(action.tone)}`}
                        >
                          {action.label}
                        </button>
                      ) : (
                        <button
                          key={action.status}
                          type="button"
                          disabled={updatingId === request.id}
                          onClick={() => updateRequest(request.id, action.status)}
                          className={`rounded-xl border px-4 py-2.5 text-sm font-black transition disabled:opacity-50 ${actionClass(action.tone)}`}
                        >
                          {updatingId === request.id ? "Updating..." : action.label}
                        </button>
                      ),
                    )}
                  </div>
                ) : null}

                {isRejecting ? (
                  <div className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4">
                    <label className="block text-sm font-bold text-slate-700">
                      Rejection reason
                      <textarea
                        rows="3"
                        maxLength="500"
                        value={rejectionReason}
                        onChange={(event) =>
                          setRejectionReason(event.target.value)
                        }
                        className="aesthetic-input mt-1.5"
                        placeholder="Tell the patient why this request cannot be processed."
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          updatingId === request.id ||
                          rejectionReason.trim().length < 3
                        }
                        onClick={() => updateRequest(request.id, "REJECTED")}
                        className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-black text-white shadow-sm shadow-red-700/20 disabled:opacity-50"
                      >
                        {updatingId === request.id
                          ? "Rejecting..."
                          : "Confirm rejection"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRejectId("");
                          setRejectionReason("");
                        }}
                        className="quiet-action"
                      >
                        Keep request
                      </button>
                    </div>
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

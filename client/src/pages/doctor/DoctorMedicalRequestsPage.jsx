import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import {
  getDoctorMedicalRequests,
  releaseDoctorMedicalRequest,
  removeDoctorMedicalRequestDocument,
  uploadDoctorMedicalRequestDocument,
} from "../../services/doctorModuleService.js";

const workStatuses = new Set(["IN_REVIEW", "READY_FOR_RELEASE"]);
const allowedDocumentTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);
const maximumDocumentSize = 5 * 1024 * 1024;

function label(value) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatFileSize(size) {
  if (!size) return "";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function getHospitalDateText(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
}

function formatDateOnly(value) {
  if (!value) return "Not set";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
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
  const removeDocumentWithVerification = useReverifiedAction(
    removeDoctorMedicalRequestDocument,
  );
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState("WORK");
  const [expandedRequestIds, setExpandedRequestIds] = useState(() => new Set());
  const [selectedFiles, setSelectedFiles] = useState({});
  const [certificateIssueDates, setCertificateIssueDates] = useState({});
  const [certificateValidUntilDates, setCertificateValidUntilDates] = useState(
    {},
  );
  const [busyId, setBusyId] = useState("");
  const [uploadProgress, setUploadProgress] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshWarning, setRefreshWarning] = useState("");
  const [uploadWarning, setUploadWarning] = useState("");
  const [uncertainUpload, setUncertainUpload] = useState(null);
  const unresolvedUploadsRef = useRef(new Map());
  const uploadsInFlightRef = useRef(new Set());
  const fileInputRefs = useRef(new Map());

  const loadRequests = useCallback(async ({ silent = false, showError = true } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const result = await getDoctorMedicalRequests();
      setRequests(result.requests);
      setRefreshWarning("");
      return true;
    } catch (requestError) {
      if (showError) setError(getApiError(requestError));
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useRealtimeRefresh(() => {
    if (!busyId) loadRequests({ silent: true });
  });

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible" && !busyId) {
        loadRequests({ silent: true });
      }
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [busyId, loadRequests]);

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

  function selectDocument(requestId, event) {
    const file = event.target.files?.[0] ?? null;
    setError("");
    setMessage("");

    if (!file) {
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      return;
    }

    if (!allowedDocumentTypes.has(file.type)) {
      event.target.value = "";
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setError("Choose a PDF, JPG, or PNG medical document.");
      return;
    }

    if (file.size > maximumDocumentSize) {
      event.target.value = "";
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setError("Medical request documents must be 5 MB or smaller.");
      return;
    }

    setSelectedFiles((current) => ({ ...current, [requestId]: file }));
  }

  async function inspectUncertainUpload(attempt) {
    try {
      const result = await getDoctorMedicalRequests();
      setRequests(result.requests);
      const currentRequest = result.requests.find(
        (item) => item.id === attempt.requestId,
      );
      if (!currentRequest) {
        const uncheckedAttempt = { ...attempt, checked: false };
        unresolvedUploadsRef.current.set(attempt.requestId, uncheckedAttempt);
        setUncertainUpload(uncheckedAttempt);
        setUploadWarning(
          "The upload outcome is unknown, and this request was not found in the list. Check it again before uploading another document.",
        );
        return;
      }
      setView(workStatuses.has(currentRequest.status) ? "WORK" : "HISTORY");
      showDetails(attempt.requestId);
      const checkedAttempt = { ...attempt, checked: true };
      unresolvedUploadsRef.current.set(attempt.requestId, checkedAttempt);
      setUncertainUpload(checkedAttempt);
      const document = currentRequest.document;
      const currentTime = Date.parse(document?.uploadedAt ?? "");
      const previousTime = Date.parse(attempt.previousUploadedAt ?? "");
      const matchingNewDocument =
        Number.isFinite(currentTime) &&
        (!Number.isFinite(previousTime) || currentTime > previousTime) &&
        document.fileName === attempt.fileName &&
        Number(document.fileSize) === attempt.fileSize;

      setUploadWarning(
        matchingNewDocument
          ? "The upload outcome is unknown. This request now lists a newer document with the same name and size. Inspect its details before deciding whether to upload again."
          : "The upload outcome is unknown. No matching new document is shown yet. Inspect this request before deciding whether to upload again.",
      );
    } catch {
      const uncheckedAttempt = { ...attempt, checked: false };
      unresolvedUploadsRef.current.set(attempt.requestId, uncheckedAttempt);
      setUncertainUpload(uncheckedAttempt);
      setUploadWarning(
        "The upload outcome is unknown, and the request list could not refresh. Check this request again before deciding whether to upload again.",
      );
    }
  }

  async function refreshUploadStatus() {
    await loadRequests({ silent: true, showError: false });
  }

  function allowUploadAfterInspection() {
    if (!uncertainUpload?.checked) return;
    unresolvedUploadsRef.current.delete(uncertainUpload.requestId);
    const next = unresolvedUploadsRef.current.values().next().value ?? null;
    setUncertainUpload(next);
    setUploadWarning(
      next
        ? "Another request still has an unknown upload outcome. Check its document before uploading again."
        : "",
    );
  }

  async function upload(request) {
    const requestId = request.id;
    if (uploadsInFlightRef.current.has(requestId)) return;
    const unresolved = unresolvedUploadsRef.current.get(requestId);
    if (unresolved) {
      setUncertainUpload(unresolved);
      setUploadWarning(
        "The upload outcome for this request is unknown. Check its document before uploading again.",
      );
      showDetails(requestId);
      return;
    }
    const file = selectedFiles[requestId];
    if (!file) {
      setError("Choose a PDF, JPG, or PNG document before uploading.");
      return;
    }

    const today = getHospitalDateText();
    const issueDate =
      certificateIssueDates[requestId] ??
      request.document?.issuedDate ??
      today;
    const validUntil =
      certificateValidUntilDates[requestId] ??
      request.document?.validUntil ??
      "";

    if (request.requestType === "MEDICAL_CERTIFICATE") {
      if (!issueDate) {
        setError("Enter the certificate issue date.");
        return;
      }
      if (issueDate > today) {
        setError("The certificate issue date cannot be in the future.");
        return;
      }
      if (validUntil && validUntil < issueDate) {
        setError("The valid until date cannot be earlier than the issue date.");
        return;
      }
      if (validUntil && validUntil < today) {
        setError("The valid until date cannot be in the past.");
        return;
      }
    }

    uploadsInFlightRef.current.add(requestId);
    setBusyId(requestId);
    setUploadProgress(0);
    setError("");
    setMessage("");
    setRefreshWarning("");
    try {
      await uploadDoctorMedicalRequestDocument(
        requestId,
        file,
        request.requestType === "MEDICAL_CERTIFICATE"
          ? { issueDate, validUntil }
          : {},
        (progress) => {
          setUploadProgress(progress);
        },
      );
      const input = fileInputRefs.current.get(requestId);
      if (input) input.value = "";
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setCertificateIssueDates((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      setCertificateValidUntilDates((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      setMessage("Document prepared. The patient was notified to pay.");
      const refreshed = await loadRequests({ showError: false });
      if (!refreshed) {
        setRefreshWarning(
          "The request list could not refresh. Check the latest request details.",
        );
      }
    } catch (requestError) {
      if (
        !requestError.response &&
        (requestError.request ||
          ["ECONNABORTED", "ERR_NETWORK", "ETIMEDOUT"].includes(requestError.code))
      ) {
        const attempt = {
          requestId,
          fileName: file.name,
          fileSize: file.size,
          previousUploadedAt: request.document?.uploadedAt ?? null,
          checked: false,
        };
        unresolvedUploadsRef.current.set(requestId, attempt);
        setUncertainUpload(attempt);
        showDetails(requestId);
        await inspectUncertainUpload(attempt);
      } else {
        setError(getApiError(requestError));
      }
    } finally {
      uploadsInFlightRef.current.delete(requestId);
      setUploadProgress(null);
      setBusyId("");
    }
  }

  async function removeDocument(requestId) {
    setBusyId(requestId);
    setUploadProgress(null);
    setError("");
    setMessage("");
    try {
      await removeDocumentWithVerification(requestId);
      setCertificateIssueDates((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      setCertificateValidUntilDates((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      setMessage("Document removed. The request returned to preparation.");
      await loadRequests();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setBusyId("");
    }
  }

  async function release(requestId) {
    setBusyId(requestId);
    setUploadProgress(null);
    setError("");
    setMessage("");
    try {
      const releasedRequest = await releaseDoctorMedicalRequest(requestId);
      setMessage(releasedRequest.deliveryMethod === "HOSPITAL_PICKUP"
        ? "The document is ready to pick up at the hospital."
        : "Document released to the patient.");
      await loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="space-y-5">
      <div className="doctor-hero-card">
        <p className="text-sm font-semibold text-(--hero-eyebrow)">
          Doctor workspace
        </p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Medical request preparation
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-(--hero-body)">
              Prepare requests approved by your secretary, then release the
              document after the secretary verifies payment.
            </p>
          </div>
          <label className="min-w-56 text-sm text-ink-soft">
            Show
            <SearchableSelect
              value={view}
              onChange={(event) => setView(event.target.value)}
              className="aesthetic-input mt-1 rounded-lg"
            >
              <option value="WORK">Needs action ({workCount})</option>
              <option value="HISTORY">
                Other requests ({Math.max(requests.length - workCount, 0)})
              </option>
            </SearchableSelect>
          </label>
        </div>
      </div>

      {message || error || refreshWarning || uploadWarning ? (
        <div className="fixed right-4 top-24 z-50 flex max-w-sm flex-col gap-2 sm:right-6">
          {message ? (
            <div
              className="status-success"
              style={{ position: "static", animation: refreshWarning ? "none" : undefined }}
            >
              {message}
            </div>
          ) : null}
          {error ? (
            <div className="status-error" style={{ position: "static" }}>
              {error}
            </div>
          ) : null}
          {refreshWarning ? (
            <div className="status-warning" style={{ position: "static", animation: "none" }}>
              <p>{refreshWarning}</p>
              <button
                type="button"
                onClick={refreshUploadStatus}
                className="mt-2 underline underline-offset-2"
              >
                Refresh request list
              </button>
            </div>
          ) : null}
          {uploadWarning ? (
            <div className="status-warning" style={{ position: "static", animation: "none" }}>
              <p>{uploadWarning}</p>
              <button
                type="button"
                onClick={() => inspectUncertainUpload(uncertainUpload)}
                className="mt-2 underline underline-offset-2"
              >
                Check this request
              </button>
              {uncertainUpload?.checked ? (
                <button
                  type="button"
                  onClick={allowUploadAfterInspection}
                  className="ml-3 underline underline-offset-2"
                >
                  I inspected this request
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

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
            const isMedicalCertificate =
              request.requestType === "MEDICAL_CERTIFICATE";
            const certificateIssueDate =
              certificateIssueDates[request.id] ??
              request.document?.issuedDate ??
              getHospitalDateText();
            const certificateValidUntil =
              certificateValidUntilDates[request.id] ??
              request.document?.validUntil ??
              "";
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
                      <p className="text-sm font-semibold text-accent-700">
                        {request.priceRule?.name ?? label(request.requestType)}
                      </p>
                      <StatusBadge
                        kind="medicalRequest"
                        label={label(request.status)}
                        status={request.status}
                      />
                    </div>
                    <h2 className="mt-2 truncate text-lg font-medium text-ink">
                      {request.patient?.name ?? "Patient"}
                    </h2>
                    <p className="mt-1 truncate text-sm text-ink-soft">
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
                        className="rounded-lg bg-success-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {busyId === request.id ? "Working..." : "Release"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => toggleDetails(request.id)}
                      className="rounded-lg border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas-soft"
                    >
                      {isExpanded ? "Hide details" : "View details"}
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-hairline pt-4 text-sm md:grid-cols-3">
                  <div>
                    <p className="text-ink-soft">Payment</p>
                    <StatusBadge
                      className="mt-1"
                      kind="payment"
                      label={paymentLabel}
                      status={paymentStatus}
                    />
                  </div>
                  <div>
                    <p className="text-ink-soft">Document</p>
                    <p className="mt-1 truncate font-medium text-ink">
                      {documentLabel}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-soft">Delivery</p>
                    <p className="mt-1 font-medium text-ink">
                      {medicalRequestDeliveryLabel(request.deliveryMethod)}
                    </p>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-4 border-t border-hairline pt-4">
                    <dl className="grid gap-4 text-sm md:grid-cols-3">
                      <div>
                        <dt className="text-ink-soft">Contact</dt>
                        <dd className="mt-1 text-ink">
                          {request.patient?.contactNumber ?? "No contact"}
                          {request.patient?.email
                            ? ` | ${request.patient.email}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Purpose</dt>
                        <dd className="mt-1 text-ink">
                          {request.purpose}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Appointment</dt>
                        <dd className="mt-1 text-ink">
                          {formatAppointment(request.appointment)}
                        </dd>
                      </div>
                    </dl>

                    {request.details ? (
                      <p className="mt-4 border-t border-hairline pt-4 text-sm leading-6 text-ink-soft">
                        {request.details}
                      </p>
                    ) : null}

                    {request.document ? (
                      <div className="mt-4 border-t border-hairline pt-4 text-sm">
                        <p className="text-ink-soft">Prepared document</p>
                        <p className="mt-1 font-medium text-ink">
                          {request.document.fileName}
                          {request.document.fileSize
                            ? ` | ${formatFileSize(request.document.fileSize)}`
                            : ""}
                        </p>
                        {isMedicalCertificate ? (
                          <p className="mt-1 text-xs font-medium text-ink-soft">
                            Issued {formatDateOnly(request.document.issuedDate)}
                            {request.document.validUntil
                              ? ` | Valid until ${formatDateOnly(request.document.validUntil)}`
                              : " | No validity date set"}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {request.payment &&
                    !canRelease &&
                    request.status === "READY_FOR_RELEASE" ? (
                      <p className="mt-4 border-t border-hairline pt-4 text-sm text-pending-700">
                        Waiting for patient payment and secretary verification.
                      </p>
                    ) : null}

                    {canEditDocument ? (
                      <div className="mt-4 border-t border-hairline pt-4">
                        <div
                          className={`grid gap-4 ${isMedicalCertificate ? "lg:grid-cols-[minmax(0,1fr)_16rem_16rem]" : ""}`}
                        >
                          <label className="block text-sm text-ink">
                            {request.document
                              ? "Replace document"
                              : "Upload document"}
                            <input
                              ref={(element) => {
                                if (element) fileInputRefs.current.set(request.id, element);
                                else fileInputRefs.current.delete(request.id);
                              }}
                              type="file"
                              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                              onChange={(event) =>
                                selectDocument(request.id, event)
                              }
                              className="mt-1.5 block w-full rounded-lg border border-hairline bg-canvas-soft px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-white"
                            />
                          </label>
                          {isMedicalCertificate ? (
                            <>
                              <label className="block text-sm text-ink">
                                Certificate issue date
                                <input
                                  type="date"
                                  required
                                  max={getHospitalDateText()}
                                  value={certificateIssueDate}
                                  onChange={(event) =>
                                    setCertificateIssueDates((current) => ({
                                      ...current,
                                      [request.id]: event.target.value,
                                    }))
                                  }
                                  className="aesthetic-input mt-1.5 rounded-lg"
                                />
                              </label>
                              <label className="block text-sm text-ink">
                                Valid until (optional)
                                <input
                                  type="date"
                                  min={certificateIssueDate}
                                  value={certificateValidUntil}
                                  onChange={(event) =>
                                    setCertificateValidUntilDates((current) => ({
                                      ...current,
                                      [request.id]: event.target.value,
                                    }))
                                  }
                                  className="aesthetic-input mt-1.5 rounded-lg"
                                />
                                <span className="mt-1 block text-xs text-ink-soft">
                                  Leave blank when no specific validity period
                                  applies.
                                </span>
                              </label>
                            </>
                          ) : null}
                        </div>
                        <p
                          className={`mt-2 text-xs font-semibold ${
                            selectedFile ? "text-success-700" : "text-ink-soft"
                          }`}
                        >
                          {selectedFile
                            ? `${selectedFile.name} (${formatFileSize(selectedFile.size)}) is ready to upload.`
                            : "PDF, JPG, or PNG up to 5 MB."}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={
                              !selectedFile ||
                              busyId === request.id ||
                              unresolvedUploadsRef.current.has(request.id)
                            }
                            onClick={() => upload(request)}
                            className="primary-action disabled:opacity-50"
                          >
                            {busyId === request.id
                              ? uploadProgress !== null && uploadProgress < 100
                                ? `Uploading ${uploadProgress}%`
                                : "Saving document..."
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
                        {unresolvedUploadsRef.current.has(request.id) ? (
                          <p className="mt-2 text-xs font-medium text-pending-700">
                            Upload paused: inspect this request before uploading another document.
                          </p>
                        ) : null}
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

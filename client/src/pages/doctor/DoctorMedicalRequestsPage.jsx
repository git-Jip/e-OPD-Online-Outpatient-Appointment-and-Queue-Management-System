import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { FormDialog } from "../../components/common/FormDialog.jsx";
import { CertificateLayoutOptions } from "../../components/medical/CertificateLayoutOptions.jsx";
import { CertificateWorkspace } from "../../components/medical/CertificateWorkspace.jsx";
import { CertificateRecords } from "../../components/medical/CertificateRecords.jsx";
import { PREDEFINED_CERTIFICATE_TEMPLATE } from "../../../../shared/certificateBody.js";
import {
  getSensitiveActionError,
  useReverifiedAction,
} from "../../hooks/useReverifiedAction.js";
import { getApiError } from "../../services/api.js";
import { medicalRequestDeliveryLabel } from "../../utils/medicalRequestDelivery.js";
import {
  getDoctorMedicalRequests,
  removeDoctorMedicalRequestDocument,
  uploadDoctorMedicalRequestDocument,
  reviewSecretaryMedicalRequest,
} from "../../services/doctorModuleService.js";

const workStatuses = new Set(["PENDING", "IN_REVIEW", "READY_FOR_RELEASE"]);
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

function needsCertificateLayout(request) {
  return (request.status === "PENDING" || request.status === "IN_REVIEW")
    && !request.hasSavedCertificate && !request.document;
}

export function DoctorMedicalRequestsPage() {
  const removeDocumentWithVerification = useReverifiedAction(
    removeDoctorMedicalRequestDocument,
  );
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState("WORK");
  const [expandedRequestIds, setExpandedRequestIds] = useState(() => new Set());
  const [selectedFiles, setSelectedFiles] = useState({});
  const [certificateBusy, setCertificateBusy] = useState(false);
  const [activeTab, setActiveTab] = useState("CERTIFICATES");
  const [certificateStatus, setCertificateStatus] = useState("DRAFT");
  const [certificatePage, setCertificatePage] = useState(1);
  const [certificateRevision, setCertificateRevision] = useState(0);
  const [certificateLayoutChoice, setCertificateLayoutChoice] = useState(null);
  const certificateWorkspaceRef = useRef(null);
  const [busyId, setBusyId] = useState("");
  const [uploadProgress, setUploadProgress] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [declineRequest, setDeclineRequest] = useState(null);
  const [declineReason, setDeclineReason] = useState("");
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
    if (!busyId) { loadRequests({ silent: true }); setCertificateRevision((current) => current + 1); }
  });

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible" && !busyId) {
        loadRequests({ silent: true });
        setCertificateRevision((current) => current + 1);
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
    if (request.requestType === "MEDICAL_CERTIFICATE") return;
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
        {},
        (progress) => {
          setUploadProgress(progress);
        },
      );
      const input = fileInputRefs.current.get(requestId);
      if (input) input.value = "";
      setSelectedFiles((current) => ({ ...current, [requestId]: null }));
      setMessage("Document prepared.");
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
      setMessage("Document removed. The request returned to preparation.");
      await loadRequests();
    } catch (requestError) {
      setError(getSensitiveActionError(requestError));
    } finally {
      setBusyId("");
    }
  }

  function openCertificateRequest(request, template) {
    setActiveTab("CERTIFICATES");
    certificateWorkspaceRef.current?.openRequest(request, template);
  }

  function showCertificateStatus(status) {
    setCertificateStatus(status);
    setCertificatePage(1);
  }

  function prepareCertificate(request) {
    if (needsCertificateLayout(request)) {
      setCertificateLayoutChoice({ requestId: request.id, template: PREDEFINED_CERTIFICATE_TEMPLATE });
    } else {
      openCertificateRequest(request);
    }
  }

  function continueCertificatePreparation() {
    if (certificateBusy || !certificateLayoutChoice) return;
    const request = requests.find(({ id }) => id === certificateLayoutChoice.requestId);
    setCertificateLayoutChoice(null);
    if (!request || (!workStatuses.has(request.status) && !request.document)) {
      setError("This request is no longer available for certificate preparation.");
      return;
    }
    openCertificateRequest(request, needsCertificateLayout(request) ? certificateLayoutChoice.template : undefined);
  }


  return (
    <section className="space-y-5">
      <PageHeader
        icon="document"
        eyebrow="Doctor workspace"
        title="Certificates & Requests"
        description="Prepare and sign patient documents. The secretary handles payment and delivery."
      />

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

      <div role="tablist" aria-label="Certificates & Requests" className="flex gap-2 rounded-xl border border-hairline bg-white p-1.5">
        <button type="button" role="tab" aria-selected={activeTab === "CERTIFICATES"} data-view-tab disabled={certificateBusy} onClick={() => setActiveTab("CERTIFICATES")} className={`flex-1 rounded-lg px-4 py-3 text-sm font-semibold ${activeTab === "CERTIFICATES" ? "bg-brand-50 text-brand-900" : "text-ink-soft hover:bg-canvas-soft"}`}>Certificates</button>
        <button type="button" role="tab" aria-selected={activeTab === "REQUESTS"} data-view-tab disabled={certificateBusy} onClick={() => setActiveTab("REQUESTS")} className={`flex-1 rounded-lg px-4 py-3 text-sm font-semibold ${activeTab === "REQUESTS" ? "bg-brand-50 text-brand-900" : "text-ink-soft hover:bg-canvas-soft"}`}>Patient requests</button>
      </div>

      <div hidden={activeTab !== "CERTIFICATES"} className="space-y-5">
      <CertificateWorkspace
        ref={certificateWorkspaceRef}
        onBusyChange={setCertificateBusy}
        onChanged={(status) => {
          if (status) showCertificateStatus(status);
          setCertificateRevision((current) => current + 1);
          loadRequests({ silent: true, showError: false }).then((refreshed) => {
            if (!refreshed) setRefreshWarning("The request list could not refresh. Check the latest request details.");
          });
        }}
        onPrepared={(status) => {
          showCertificateStatus(status === "ISSUED" ? "ISSUED" : "READY_FOR_RELEASE");
          setCertificateRevision((current) => current + 1);
          loadRequests({ silent: true, showError: false }).then((refreshed) => {
            if (!refreshed) setRefreshWarning("The request list could not refresh. Check the latest request details.");
          });
        }}
      />
      <CertificateRecords
        revision={certificateRevision}
        status={certificateStatus}
        page={certificatePage}
        onPageChange={setCertificatePage}
        onStatusChange={showCertificateStatus}
        workspaceBusy={certificateBusy}
        onResume={(record) => certificateWorkspaceRef.current?.openCertificate(record)}
        onDeleted={(certificateId) => {
          certificateWorkspaceRef.current?.discardDeletedCertificate(certificateId);
          setCertificateRevision((current) => current + 1);
          loadRequests({ silent: true, showError: false }).then((refreshed) => {
            if (!refreshed) setRefreshWarning("The request list could not refresh. Check the latest request details.");
          });
        }}
      />
      </div>

      <section hidden={activeTab !== "REQUESTS"} aria-label="Patient requests" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><h2 className="text-xl font-semibold tracking-tight text-ink">Patient requests</h2><p className="mt-1 text-sm text-ink-soft">Prepare certificates requested by patients and manage other document requests.</p></div>
          <label className="min-w-56 text-sm text-ink-soft">
            Show
            <SearchableSelect value={view} onChange={(event) => setView(event.target.value)} className="aesthetic-input mt-1 rounded-lg">
              <option value="WORK">Needs action ({workCount})</option>
              <option value="HISTORY">Other requests ({Math.max(requests.length - workCount, 0)})</option>
            </SearchableSelect>
          </label>
        </div>
      <div className="grid gap-3">
        {loading ? (
          <div className="patient-empty-state">Loading medical requests...</div>
        ) : visibleRequests.length === 0 ? (
          <div className="patient-empty-state">
            {view === "WORK"
              ? "No medical requests need preparation."
              : "No other medical requests yet."}
          </div>
        ) : (
          visibleRequests.map((request) => {
            const selectedFile = selectedFiles[request.id];
            const isMedicalCertificate =
              request.requestType === "MEDICAL_CERTIFICATE";
            const canEditDocument = workStatuses.has(request.status) && (!request.requiresPaymentFirst || request.payment?.status === "VERIFIED");
            const canUploadDocument = canEditDocument && !isMedicalCertificate;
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
                        status={request.status}
                        label={request.status === "RELEASED" ? request.deliveryMethod === "HOSPITAL_PICKUP" ? "Completed" : "Sent to patient" : request.status === "READY_FOR_RELEASE" ? "With secretary" : undefined}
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
                    {request.requiresPaymentFirst && ["PENDING", "IN_REVIEW"].includes(request.status) && !request.document ? <button type="button" className="quiet-action text-danger-700" onClick={() => { setDeclineRequest(request); setDeclineReason(""); }}>Cannot issue</button> : null}
                    {isMedicalCertificate && (canEditDocument || request.document) ? (
                      <button
                        type="button"
                        disabled={certificateBusy || busyId === request.id}
                        onClick={() => prepareCertificate(request)}
                        className={canEditDocument ? "primary-action disabled:opacity-50" : "quiet-action px-3 py-2"}
                      >
                        {canEditDocument ? "Prepare certificate" : "View certificate"}
                      </button>
                    ) : null}
                    {canUploadDocument ? (
                      <button
                        type="button"
                        onClick={() => showDetails(request.id)}
                        className="quiet-action px-3 py-2"
                      >
                        {request.document ? "Replace document" : "Upload document"}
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

                {request.status === "READY_FOR_RELEASE" ? <p className="mt-4 rounded-lg bg-canvas-soft p-3 text-sm text-ink-soft">The secretary verifies this document's payment, then sends it online or completes the hospital handover.</p> : null}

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



                    {canUploadDocument ? (
                      <div className="mt-4 border-t border-hairline pt-4">
                        <div className="grid gap-4">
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
      {certificateLayoutChoice ? (
        <FormDialog
          open
          title="Choose certificate layout"
          onClose={() => setCertificateLayoutChoice(null)}
          footer={(
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="quiet-action" onClick={() => setCertificateLayoutChoice(null)}>Cancel</button>
              <button type="button" className="primary-action disabled:opacity-50" disabled={certificateBusy} onClick={continueCertificatePreparation}>Continue</button>
            </div>
          )}
        >
          <CertificateLayoutOptions
            value={certificateLayoutChoice.template}
            onChange={(template) => setCertificateLayoutChoice((choice) => choice && { ...choice, template })}
            disabled={certificateBusy}
          />
        </FormDialog>
      ) : null}
      {declineRequest ? <FormDialog open title="Unable to issue this document" onClose={() => !busyId && setDeclineRequest(null)} closeDisabled={Boolean(busyId)} footer={<>
        <button type="button" className="quiet-action" disabled={Boolean(busyId)} onClick={() => setDeclineRequest(null)}>Keep request</button>
        <button type="button" className="primary-action" disabled={Boolean(busyId) || declineReason.trim().length < 3} onClick={async () => {
          setBusyId(declineRequest.id); setError("");
          try {
            await reviewSecretaryMedicalRequest(declineRequest.id, { status: "REJECTED", rejectionReason: declineReason });
            setDeclineRequest(null); setMessage("The patient has been informed. The secretary will handle any refund due."); await loadRequests();
          } catch (requestError) { setError(getApiError(requestError)); }
          finally { setBusyId(""); }
        }}>Confirm unable to issue</button>
      </>}>
        <p className="text-sm leading-6 text-ink-soft">Explain why this request cannot be fulfilled. The patient will see this reason. A paid request remains recorded while the hospital handles its full refund.</p>
        <label className="mt-4 block text-sm font-medium text-ink">Reason<textarea className="aesthetic-input mt-2" rows={3} value={declineReason} onChange={event => setDeclineReason(event.target.value)} maxLength={500} /></label>
      </FormDialog> : null}
    </section>
  );
}

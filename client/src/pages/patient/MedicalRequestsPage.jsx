import { SearchableSelect } from "../../components/common/SearchableSelect.jsx";
import { certificateTypes, certificateType, isVisitProof, medicalRequestName } from "../../../../shared/medicalRequestCertificates.js";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { PageHeader } from "../../components/common/PageHeader.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelMedicalRequest,
  createMedicalRequest,
  getMedicalRequestVisits,
  getMedicalRequestPriceRules,
  getMedicalRequests,
} from "../../services/patientService.js";
import { money } from "../../utils/money.js";
import { medicalRequestDeliveryOptions } from "../../utils/medicalRequestDelivery.js";
import { statusPresentation } from "../../utils/statusTone.js";
import { clinicMethodLabel, formatClinicTime } from "../../utils/weeklySchedule.js";

const initialForm = {
  appointmentId: "",
  priceRuleId: "",
  requestType: "",
  certificateKind: "DOCTOR_CERTIFICATE",
  otherRequestDetails: "",
  purpose: "",
  details: "",
  deliveryMethod: "ONLINE",
};

const cancellableStatuses = ["PENDING", "IN_REVIEW"];
const statusFilters = [
  { label: "All", value: "ALL" },
  { label: "Open", value: "OPEN" },
  { label: "Ready", value: "READY_FOR_RELEASE" },
  { label: "Rejected", value: "REJECTED" },
];

function formatLabel(value) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function requestName(request) {
  if (request.requestType === "MEDICAL_CERTIFICATE") return medicalRequestName(request);
  return request.priceRule?.name ?? formatLabel(request.requestType);
}

function patientDeliveryLabel(value) {
  return value === "HOSPITAL_PICKUP" ? "Pick up" : "Send Online";
}

function requestStatusLabel(request) {
  if (request.refundCompletedAt) return "Refund recorded";
  if (request.refundRequestedAt) return "Awaiting refund";
  if (request.requiresPaymentFirst && ["PENDING", "IN_REVIEW"].includes(request.status)) {
    if (request.payment?.status === "PENDING_VERIFICATION") return "Payment under review";
    if (request.payment?.status !== "VERIFIED") return "Awaiting payment";
    return isVisitProof(request) ? "Preparing proof" : "Awaiting doctor";
  }
  if (request.status === "PENDING") return "Requested";
  if (request.status !== "READY_FOR_RELEASE" || !request.payment) {
    return statusPresentation("medicalRequest", request.status).label;
  }

  if (!request.payment.isPosted) {
    return "Charges being prepared";
  }

  const labels = {
    UNPAID: "To Pay",
    REJECTED: "Payment correction needed",
    PENDING_VERIFICATION: "Payment under review",
    VERIFIED: "Ready for release",
  };
  return labels[request.payment.status] ?? formatLabel(request.status);
}

function displayDate(value) {
  if (!value) {
    return "";
  }

  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value);
  return date.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(/^\d{4}-\d{2}-\d{2}$/.test(value) ? { timeZone: "UTC" } : {}),
  });
}

function visitDoctorName(name) {
  return formatDoctorName(name);
}

function requestPrice(request) {
  if (request.payment?.isPosted) {
    return money(request.payment.amountDue);
  }

  return request.priceRule ? money(request.priceRule.amount) : "To be set";
}

function requestPaymentLabel(request) {
  if (!request.payment) return "No bill yet";
  if (!request.payment.isPosted) return "Charges being prepared";

  const labels = {
    UNPAID: "Payment required",
    REJECTED: "Payment correction needed",
    PENDING_VERIFICATION: "Payment under review",
    VERIFIED: "Payment verified",
  };

  return labels[request.payment.status] ?? formatLabel(request.payment.status);
}

function MedicalRequestRow({ request, onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`View ${requestName(request)} request details`}
      className="group grid w-full gap-3 px-4 py-4 text-left transition hover:bg-brand-50/60 focus-visible:bg-brand-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 sm:px-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(9rem,0.5fr)_minmax(10rem,0.6fr)_auto] lg:items-center lg:gap-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-brand-100 bg-brand-50 text-brand-700">
          <svg
            aria-hidden="true"
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
          >
            <path
              d="M7 3.5h7l4 4v13H7v-17Zm7 0v4h4M10 12h5M10 16h5"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
            />
          </svg>
        </span>
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate font-semibold text-ink">
              {requestName(request)}
            </h3>
            <StatusBadge
              className="shrink-0"
              kind="medicalRequest"
              label={requestStatusLabel(request)}
              status={request.status}
            />
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-ink-soft">
            {request.purpose}
          </p>
          <p className="mt-0.5 text-xs text-ink-soft">
            Requested {displayDate(request.createdAt)}
          </p>
        </div>
      </div>

      <div className="pl-14 lg:pl-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          How to get it
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {patientDeliveryLabel(request.deliveryMethod)}
        </p>
      </div>

      <div className="pl-14 lg:pl-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Billing
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          {requestPaymentLabel(request)}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 pl-14 lg:justify-end lg:pl-0">
        <div className="lg:text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Price
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
            {requestPrice(request)}
          </p>
        </div>
        <svg
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand-700"
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            d="m9 18 6-6-6-6"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      </div>
    </button>
  );
}

function MedicalRequestDetailsModal({
  request,
  cancelId,
  cancelling,
  onBeginCancel,
  onConfirmCancel,
  onKeepRequest,
  onClose,
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocusedElement = document.activeElement;

    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
      if (
        previouslyFocusedElement?.isConnected &&
        typeof previouslyFocusedElement.focus === "function"
      ) {
        previouslyFocusedElement.focus();
      }
    };
  }, [onClose]);

  const canCancel = cancellableStatuses.includes(request.status) && (!request.payment || ["UNPAID", "REJECTED"].includes(request.payment.status));
  const canPay =
    request.payment?.isPosted &&
    ["UNPAID", "REJECTED"].includes(request.payment.status);

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-2 sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="medical-request-details-title"
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
              <svg
                aria-hidden="true"
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
              >
                <path
                  d="M7 3.5h7l4 4v13H7v-17Zm7 0v4h4M10 12h5M10 16h5"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.8"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-accent-700">
                Medical request
              </p>
              <h2
                id="medical-request-details-title"
                className="mt-1 text-xl font-semibold tracking-tight text-ink"
              >
                {requestName(request)}
              </h2>
              <p className="mt-1 text-sm font-medium text-ink-soft">
                Requested {displayDate(request.createdAt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close medical request details"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            ×
          </button>
        </header>

        <div className="min-h-0 flex-auto overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)] lg:items-start">
            <div className="space-y-5">
              <section className="rounded-xl border border-hairline p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-ink">
                    Request information
                  </h3>
                  <StatusBadge
                    kind="medicalRequest"
                    label={requestStatusLabel(request)}
                    status={request.status}
                  />
                </div>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Purpose
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {request.purpose}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      How to get it
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-ink">
                      {patientDeliveryLabel(request.deliveryMethod)}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Additional details
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap text-sm leading-6 text-ink">
                      {request.details || "No additional details provided."}
                    </dd>
                  </div>
                </dl>

                {request.rejectionReason ? (
                  <div className="mt-4 rounded-lg border border-danger-200 bg-danger-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-danger-700">
                      Rejection reason
                    </p>
                    <p className="mt-1 text-sm font-semibold text-danger-800">
                      {request.rejectionReason}
                    </p>
                  </div>
                ) : null}
              </section>

              <section className="rounded-xl border border-hairline p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-ink">
                  Related visit
                </h3>
                {request.appointment ? (
                  <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                        Doctor
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-ink">
                        {request.appointment.doctor.name}
                      </dd>
                      <dd className="mt-0.5 text-xs font-medium text-ink-soft">
                        {request.appointment.doctor.specialization}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                        Appointment
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-ink">
                        {displayDate(request.appointment.appointmentDate)}
                      </dd>
                      <dd className="mt-0.5 text-xs font-medium text-ink-soft">
                        {request.appointment.bookingPath === "SCHEDULE"
                          ? "Clinic queue"
                          : `${request.appointment.startTime} - ${request.appointment.endTime}`}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <div className="mt-3 text-sm">
                    {request.doctor ? <><p className="font-semibold text-ink">{request.doctor.name}</p><p className="mt-1 text-ink-soft">{request.doctor.specialization}</p></> : null}
                    <p className="mt-2 font-medium text-ink-soft">No visit is linked to this document.</p>
                  </div>
                )}
              </section>
            </div>

            <div className="space-y-5">
              <section className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 sm:p-5">
                {request.refundRequestedAt ? <div className="mb-4 rounded-lg border border-hairline bg-white p-3 text-sm leading-6 text-ink">
                  <p className="font-semibold">{request.refundCompletedAt ? "Hospital refund recorded" : "Hospital refund pending"}</p>
                  <p className="mt-1 text-ink-soft">{request.refundCompletedAt ? `Reference: ${request.refundReference}` : "The hospital could not issue this document and will arrange a full refund of its fee. Contact the clinic for assistance."}</p>
                </div> : null}
                <p className="text-sm font-semibold text-accent-700">
                  Billing summary
                </p>
                <div className="mt-3 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-ink-soft">Price</p>
                    <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">
                      {requestPrice(request)}
                    </p>
                  </div>
                  <span className="rounded-full border border-hairline bg-white px-3 py-1 text-xs font-semibold text-ink">
                    {requestPaymentLabel(request)}
                  </span>
                </div>

                {request.payment?.isPosted ? (
                  <dl className="mt-4 grid gap-2 border-t border-brand-100 pt-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-ink-soft">Amount due</dt>
                      <dd className="font-semibold tabular-nums text-ink-soft">
                        {money(request.payment.amountDue)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-ink-soft">Amount paid</dt>
                      <dd className="font-semibold tabular-nums text-ink-soft">
                        {money(request.payment.amountPaid)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-4 border-t border-brand-100 pt-4 text-xs font-medium leading-5 text-ink-soft">
                    Your bill will appear in Payments when the clinic has prepared your charges.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-hairline p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-ink">
                  Request activity
                </h3>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Requested</dt>
                    <dd className="font-semibold text-ink">
                      {displayDate(request.createdAt)}
                    </dd>
                  </div>
                  {request.reviewedAt ? (
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-ink-soft">Reviewed</dt>
                      <dd className="font-semibold text-ink">
                        {displayDate(request.reviewedAt)}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-ink-soft">Last updated</dt>
                    <dd className="font-semibold text-ink">
                      {displayDate(request.updatedAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              {cancelId === request.id ? (
                <section className="rounded-xl border border-danger-200 bg-danger-50 p-4">
                  <p className="text-sm font-semibold text-danger-900">
                    Cancel this medical request?
                  </p>
                  <p className="mt-1 text-xs font-medium leading-5 text-danger-700">
                    It will be removed from your active request tracking.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onConfirmCancel(request.id)}
                      disabled={cancelling}
                      className="rounded-xl bg-danger-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {cancelling ? "Cancelling..." : "Confirm cancellation"}
                    </button>
                    <button
                      type="button"
                      onClick={onKeepRequest}
                      disabled={cancelling}
                      className="quiet-action"
                    >
                      Keep request
                    </button>
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
          <div>
            {canCancel && cancelId !== request.id ? (
              <button
                type="button"
                onClick={() => onBeginCancel(request.id)}
                className="text-sm font-semibold text-danger-600 transition hover:text-danger-700 hover:underline"
              >
                Cancel request
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onClose} className="quiet-action">
              Close
            </button>
            {canPay ? (
              <Link to={`/patient/payments?bill=${encodeURIComponent(request.payment.id)}`} className="primary-action">
                Go to payment
              </Link>
            ) : null}
          </div>
        </footer>
      </section>
    </div>
  );
}

export function MedicalRequestsPage() {
  const navigate = useNavigate();
  const submissionAttempt = useRef(null);
  const [form, setForm] = useState(initialForm);
  const [requests, setRequests] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [visitsLoading, setVisitsLoading] = useState(true);
  const [visitsError, setVisitsError] = useState("");
  const visitsLoadId = useRef(0);
  const submitBusy = useRef(false);
  const [priceRules, setPriceRules] = useState([]);
  const [priceRuleVisitId, setPriceRuleVisitId] = useState("");
  const [priceRulesError, setPriceRulesError] = useState("");
  const [priceRulesLoading, setPriceRulesLoading] = useState(false);
  const [priceRuleRefreshKey, setPriceRuleRefreshKey] = useState(0);
  const [activeStatus, setActiveStatus] = useState("ALL");
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [cancellingId, setCancellingId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadRequests = useCallback(() => {
    getMedicalRequests()
      .then(setRequests)
      .catch((requestError) => setError(getApiError(requestError)));
  }, []);

  const loadVisits = useCallback(async () => {
    const loadId = ++visitsLoadId.current;
    setVisitsLoading(true);
    setVisitsError("");
    try {
      const visits = await getMedicalRequestVisits();
      if (loadId !== visitsLoadId.current) return;
      setAppointments(visits);
      setForm((current) => {
        if (visits.some((visit) => visit.id === current.appointmentId)) return current;
        return {
          ...current,
          appointmentId: visits.length === 1 ? visits[0].id : "",
          priceRuleId: "",
          requestType: "",
          otherRequestDetails: "",
        };
      });
    } catch (requestError) {
      if (loadId === visitsLoadId.current) setVisitsError(getApiError(requestError));
    } finally {
      if (loadId === visitsLoadId.current) setVisitsLoading(false);
    }
  }, []);

  const loadData = useCallback(() => {
    loadRequests();
    loadVisits();
  }, [loadRequests, loadVisits]);

  useEffect(() => {
    loadData();
    return () => { visitsLoadId.current += 1; };
  }, [loadData]);

  useRealtimeRefresh(() => {
    loadData();
    setPriceRuleRefreshKey((current) => current + 1);
  });

  useEffect(() => {
    let current = true;
    setPriceRules([]);
    setPriceRuleVisitId("");
    setPriceRulesError("");
    setPriceRulesLoading(Boolean(form.appointmentId));
    if (!form.appointmentId) return () => { current = false; };

    const appointmentId = form.appointmentId;
    getMedicalRequestPriceRules(appointmentId)
      .then((rules) => {
        if (!current) return;
        setPriceRules(rules);
        setPriceRuleVisitId(appointmentId);
        const available = rules.filter((entry) => entry.priceRule);
        setForm((previous) => {
          if (previous.appointmentId !== appointmentId) return previous;
          const selected = previous.requestType === "MEDICAL_CERTIFICATE"
            ? available.find(entry => entry.requestType === "MEDICAL_CERTIFICATE" && entry.priceRule.code === certificateType(previous).code)
            : available.find((entry) => entry.priceRule.id === previous.priceRuleId) ?? available[0];
          if (!selected && previous.requestType === "MEDICAL_CERTIFICATE") return { ...previous, priceRuleId: "" };
          if (previous.priceRuleId === (selected?.priceRule.id ?? "") &&
              previous.requestType === (selected?.requestType ?? "")) return previous;
          return {
            ...previous,
            priceRuleId: selected?.priceRule.id ?? "",
            requestType: selected?.requestType ?? "",
            certificateKind: selected?.certificateKind ?? (selected?.priceRule.code === "REQUEST_PROOF_OF_VISIT" ? "PROOF_OF_VISIT" : "DOCTOR_CERTIFICATE"),
            otherRequestDetails: selected?.priceRule.code === "REQUEST_OTHER" ? previous.otherRequestDetails : "",
          };
        });
        setPriceRulesLoading(false);
      })
      .catch((requestError) => {
        if (!current) return;
        setPriceRulesError(getApiError(requestError));
        setPriceRulesLoading(false);
        if (requestError.response?.status === 409) loadVisits();
      });
    return () => { current = false; };
  }, [form.appointmentId, priceRuleRefreshKey, loadVisits]);

  const availableRequestTypes = priceRuleVisitId === form.appointmentId
    ? priceRules.filter((entry) => entry.priceRule)
    : [];
  const selectedRequestType = availableRequestTypes.find(
    (entry) => entry.priceRule.id === form.priceRuleId,
  );
  const selectedPriceRule = selectedRequestType?.priceRule;
  const unavailableReason = selectedRequestType?.available === false ? selectedRequestType.availabilityReason : "";
  const selectedCertificate = certificateType(form);
  const requestCategories = availableRequestTypes.filter((entry, index, all) => entry.requestType !== "MEDICAL_CERTIFICATE" ||
    index === all.findIndex(item => item.requestType === "MEDICAL_CERTIFICATE"));
  const needsOtherDetails = selectedPriceRule?.code === "REQUEST_OTHER";
  const selectedAppointment = appointments.find(
    (appointment) => appointment.id === form.appointmentId,
  );
  const selectedPriceText = selectedPriceRule
    ? money(selectedPriceRule.amount)
    : "—";
  const trackableRequests = useMemo(
    () =>
      requests.filter(
        (request) => !["RELEASED", "CANCELLED"].includes(request.status),
      ),
    [requests],
  );
  const openRequestCount = useMemo(
    () =>
      trackableRequests.filter((request) =>
        ["PENDING", "IN_REVIEW"].includes(request.status),
      ).length,
    [trackableRequests],
  );
  const filteredRequests = useMemo(() => {
    if (activeStatus === "ALL") {
      return trackableRequests;
    }
    if (activeStatus === "OPEN") {
      return trackableRequests.filter((request) =>
        ["PENDING", "IN_REVIEW"].includes(request.status),
      );
    }
    return trackableRequests.filter(
      (request) => request.status === activeStatus,
    );
  }, [activeStatus, trackableRequests]);

  function filterCount(filterValue) {
    if (filterValue === "ALL") {
      return trackableRequests.length;
    }
    if (filterValue === "OPEN") {
      return openRequestCount;
    }
    return trackableRequests.filter(
      (request) => request.status === filterValue,
    ).length;
  }

  const visibleStatusFilters = statusFilters.filter(
    (filter) => filter.value === "ALL" || filterCount(filter.value) > 0,
  );
  const selectedRequest =
    trackableRequests.find((request) => request.id === selectedRequestId) ?? null;

  const closeRequestDetails = useCallback(() => {
    setSelectedRequestId("");
    setCancelId("");
  }, []);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => {
      const nextForm = { ...current, ...(name !== "requestCategory" ? { [name]: value } : {}) };

      if (name === "requestCategory") {
        const selected = value === "MEDICAL_CERTIFICATE"
          ? priceRules.find(entry => entry.requestType === "MEDICAL_CERTIFICATE" && entry.priceRule?.code === certificateType(current).code)
            ?? priceRules.find(entry => entry.requestType === "MEDICAL_CERTIFICATE" && entry.priceRule)
          : priceRules.find(entry => entry.priceRule?.id === value);
        nextForm.requestType = selected?.requestType ?? "";
        nextForm.priceRuleId = selected?.priceRule?.id ?? "";
        nextForm.certificateKind = selected?.priceRule?.code === "REQUEST_PROOF_OF_VISIT" ? "PROOF_OF_VISIT" : "DOCTOR_CERTIFICATE";
        nextForm.otherRequestDetails = "";
      }
      if (name === "certificateKind") {
        nextForm.priceRuleId = priceRules.find(entry => entry.priceRule?.code === certificateType({ certificateKind: value }).code)?.priceRule?.id ?? "";
      }

      if (name === "priceRuleId") {
        const selected = priceRules.find((entry) => entry.priceRule?.id === value);
        nextForm.requestType = selected?.requestType ?? "";
        if (selected?.priceRule?.code !== "REQUEST_OTHER") nextForm.otherRequestDetails = "";
      }
      if (name === "appointmentId") {
        nextForm.priceRuleId = "";
        nextForm.requestType = "";
        nextForm.otherRequestDetails = "";
      }

      return nextForm;
    });
    setError("");
    setMessage("");
  }

  async function submitRequest(event) {
    event.preventDefault();
    if (submitBusy.current) return;
    submitBusy.current = true;
    setError("");
    setMessage("");
    setSubmitting(true);

    try {
      const { otherRequestDetails, ...requestPayload } = form;
      const trimmedOtherDetails = otherRequestDetails.trim();

      if (visitsLoading || visitsError || !selectedAppointment) {
        setError("Choose one of your recent completed visits to continue.");
        return;
      }

      if (priceRulesLoading || !selectedPriceRule || priceRulesError || unavailableReason) {
        setError(unavailableReason || "Select an available document for this visit.");
        return;
      }

      if (needsOtherDetails && trimmedOtherDetails.length < 2) {
        setError("Please specify the other medical request.");
        return;
      }

      const payload = {
        ...requestPayload,
        certificateKind: requestPayload.requestType === "MEDICAL_CERTIFICATE" ? requestPayload.certificateKind : undefined,
        quotedAmount: selectedPriceRule.amount,
        details:
          needsOtherDetails
            ? [
                `Please specify: ${trimmedOtherDetails}`,
                requestPayload.details.trim(),
              ]
                .filter(Boolean)
                .join("\n")
            : requestPayload.details,
      };
      const fingerprint = JSON.stringify({ ...payload, quotedAmount: undefined });
      if (submissionAttempt.current?.fingerprint !== fingerprint) submissionAttempt.current = { fingerprint, key: crypto.randomUUID() };
      const created = await createMedicalRequest({ ...payload, submissionKey: submissionAttempt.current.key });
      submissionAttempt.current = null;
      if (created.payment?.isPosted && ["UNPAID", "REJECTED"].includes(created.payment.status)) {
        navigate(`/patient/payments?bill=${encodeURIComponent(created.payment.id)}`);
        return;
      }
      setForm({ ...initialForm, appointmentId: form.appointmentId, deliveryMethod: form.deliveryMethod });
      setPriceRuleRefreshKey((current) => current + 1);
      setMessage("Your request is saved. Processing starts after payment is verified.");
      loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
      if (requestError.response?.status === 409) {
        loadVisits();
        setPriceRuleRefreshKey((current) => current + 1);
      }
    } finally {
      submitBusy.current = false;
      setSubmitting(false);
    }
  }

  async function handleCancellation(requestId) {
    setError("");
    setMessage("");
    setCancellingId(requestId);

    try {
      await cancelMedicalRequest(requestId);
      setCancelId("");
      setSelectedRequestId("");
      setActiveStatus("ALL");
      setMessage("Medical request cancelled successfully.");
      loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setCancellingId("");
    }
  }

  return (
    <section className="mx-auto w-full max-w-[90rem]">
      <PageHeader
        icon="document"
        eyebrow="Patient documents"
        title="Certificates & Requests"
        description="Choose your document, pay the fee, and follow its progress here."
      />

      {message ? <div className="status-success" role="status">{message}</div> : null}
      {error ? <div className="status-error" role="alert">{error}</div> : null}

      {visitsLoading && appointments.length === 0 ? (
        <div className="surface-card mt-6 flex min-h-60 items-center justify-center gap-3 p-6 text-sm text-ink-soft" role="status">
          <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-hairline border-t-brand-700 motion-reduce:animate-none" />
          Loading your recent visits…
        </div>
      ) : visitsError ? (
        <div className="surface-card mt-6 p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-ink">We couldn’t load your recent visits</h2>
          <p className="mt-2 text-sm text-ink-soft" role="alert">{visitsError}</p>
          <button type="button" onClick={loadVisits} className="secondary-action mt-5">Try again</button>
        </div>
      ) : appointments.length === 0 ? (
        <div className="surface-card mt-6 flex flex-col items-center px-6 py-12 text-center sm:py-16">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-canvas-muted text-ink-soft">
            <LineIcon name="clipboard" className="h-6 w-6" />
          </span>
          <h2 className="mt-5 text-xl font-semibold text-ink">No completed visits yet</h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-ink-soft">
            After your consultation, your latest appointment and clinic visit will appear here so you can request a document.
          </p>
          <Link to="/patient/doctors" className="primary-action mt-6">Find a doctor</Link>
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <form id="medical-request-form" onSubmit={submitRequest} className="surface-card min-w-0 overflow-hidden">
            <fieldset disabled={submitting || visitsLoading} className="min-w-0 border-b border-hairline p-5 sm:p-6">
              <legend className="sr-only">Choose a completed visit</legend>
              <div className="flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">1</span>
                <div>
                  <h2 className="text-lg font-semibold text-ink">Choose your latest completed consultation</h2>
                  <p className="mt-1 text-sm leading-6 text-ink-soft">Your latest completed visit of each type is available below.</p>
                </div>
              </div>
              <div className={`mt-5 grid gap-3 ${appointments.length > 1 ? "md:grid-cols-2" : ""}`}>
                {appointments.map((visit) => {
                  const selected = form.appointmentId === visit.id;
                  const method = clinicMethodLabel(visit.bookingPath);
                  return (
                    <label key={visit.id} className={`relative flex min-w-0 cursor-pointer flex-col rounded-xl border p-4 transition focus-within:ring-2 focus-within:ring-brand-600 focus-within:ring-offset-2 ${selected ? "border-brand-700 bg-brand-50/70 shadow-sm" : "border-hairline bg-white hover:border-brand-300 hover:bg-brand-50/30"}`}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                          <LineIcon name={visit.bookingPath === "SCHEDULE" ? "queue" : "calendar"} className="h-4 w-4 shrink-0 text-brand-700" />
                          {method}
                        </span>
                        <input
                          type="radio"
                          name="appointmentId"
                          value={visit.id}
                          checked={selected}
                          onChange={updateField}
                          aria-label={`${method} visit on ${displayDate(visit.appointmentDate)}`}
                          required
                          className="h-4 w-4 shrink-0 accent-brand-700"
                        />
                      </div>
                      <span className="mt-5 text-base font-semibold text-ink">{displayDate(visit.appointmentDate)}</span>
                      <span className="mt-1 break-words text-sm font-semibold leading-6 text-ink">{visitDoctorName(visit.doctor.name)}</span>
                      <span className="mt-0.5 text-xs leading-5 text-ink-soft">{visit.doctor.specialization}</span>
                      {visit.bookingPath === "APPOINTMENT" ? (
                        <span className="mt-3 text-xs text-ink-soft">{formatClinicTime(visit.startTime)} – {formatClinicTime(visit.endTime)}</span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset disabled={!selectedAppointment || submitting || visitsLoading} className="min-w-0 p-5 sm:p-6">
              <legend className="sr-only">Document details</legend>
              <div className="mb-5 flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">2</span>
                <div>
                  <h2 className="text-lg font-semibold text-ink">Document details</h2>
                  <p className="mt-1 text-sm leading-6 text-ink-soft">
                    {selectedAppointment ? "Choose a document and tell us what you need it for." : "Select a visit above to see the available documents."}
                  </p>
                </div>
              </div>

              <label className="block text-sm font-semibold text-ink">
                Request type
                <SearchableSelect
                  name="requestCategory"
                  value={form.requestType === "MEDICAL_CERTIFICATE" ? "MEDICAL_CERTIFICATE" : form.priceRuleId}
                  onChange={updateField}
                  disabled={!selectedAppointment || submitting || priceRulesLoading || availableRequestTypes.length === 0}
                  className="aesthetic-input mt-1.5 border-hairline focus:border-brand-deep-500 focus:ring-brand-deep-100"
                  required
                >
                  <option value="">
                    {!selectedAppointment ? "Choose a visit first" : priceRulesLoading ? "Loading documents…" : availableRequestTypes.length === 0 ? "No documents available" : "Select a document"}
                  </option>
                  {requestCategories.map((entry) => (
                    <option key={entry.priceRule.id} value={entry.requestType === "MEDICAL_CERTIFICATE" ? "MEDICAL_CERTIFICATE" : entry.priceRule.id}>{entry.requestType === "MEDICAL_CERTIFICATE" ? "Medical Certificate" : entry.priceRule.name}</option>
                  ))}
                </SearchableSelect>
              </label>

              {form.requestType === "MEDICAL_CERTIFICATE" ? <div className="mt-5">
                <label className="block text-sm font-semibold text-ink" htmlFor="certificateKind">Certificate type</label>
                <select id="certificateKind" name="certificateKind" value={form.certificateKind} onChange={updateField}
                  aria-describedby="certificate-type-help" className="aesthetic-input mt-1.5" required>
                  {certificateTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
                </select>
                <div id="certificate-type-help" aria-live="polite" className="mt-3 flex items-start gap-2.5 rounded-lg bg-canvas-soft px-3.5 py-3 text-sm leading-6 text-ink-soft">
                  <LineIcon name={form.certificateKind === "PROOF_OF_VISIT" ? "document" : "clipboard"} className="mt-1 h-4 w-4 shrink-0 text-brand-700" />
                  <p>{selectedCertificate.description}{!selectedPriceRule && !priceRulesLoading ? <span className="mt-1 block font-medium text-pending-800">The clinic has not set a fee for this option yet. Choose another type or contact the clinic.</span> : unavailableReason ? <span className="mt-1 block font-medium text-pending-800">{unavailableReason}</span> : null}</p>
                </div>
              </div> : null}
              {priceRulesError ? (
                <div className="mt-3 rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm">
                  <p role="alert" className="text-danger-800">{priceRulesError}</p>
                  <button type="button" onClick={() => setPriceRuleRefreshKey((current) => current + 1)} className="mt-2 font-semibold text-danger-800 underline underline-offset-4">Reload document types</button>
                </div>
              ) : selectedAppointment && !priceRulesLoading && priceRuleVisitId === form.appointmentId && availableRequestTypes.length === 0 ? (
                <p className="mt-3 text-sm leading-6 text-ink-soft">Documents are not available for this doctor yet. Please contact the clinic for help.</p>
              ) : null}

              {needsOtherDetails ? (
                <FormField label="Please specify" name="otherRequestDetails" placeholder="Example: vaccination record, referral form" required minLength="2" maxLength="200" value={form.otherRequestDetails} onChange={updateField} className="mt-4" />
              ) : null}

              <div className="mt-4">
                <FormField label="Purpose" name="purpose" placeholder="Example: school or work requirement" required minLength="5" maxLength="500" value={form.purpose} onChange={updateField} />
              </div>
              <fieldset className="mt-5 min-w-0">
                <legend className="text-sm font-semibold text-ink">How would you like to get your document?</legend>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {medicalRequestDeliveryOptions.map((option) => {
                    const selected = form.deliveryMethod === option.value;
                    const label = patientDeliveryLabel(option.value);
                    return (
                      <label key={option.value} className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-4 transition focus-within:ring-2 focus-within:ring-brand-600 focus-within:ring-offset-2 ${selected ? "border-brand-700 bg-brand-50/70" : "border-hairline bg-white hover:border-brand-300"}`}>
                        <LineIcon name={option.icon} className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-6 text-ink">{label}</span>
                          <span className="mt-1 block text-xs leading-5 text-ink-soft">{option.description}</span>
                        </span>
                        <input type="radio" name="deliveryMethod" value={option.value} checked={selected} onChange={updateField} aria-label={label} required className="mt-1 h-4 w-4 shrink-0 accent-brand-700" />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <label className="mt-4 block text-sm font-semibold text-ink">
                Additional details (optional)
                <textarea name="details" rows="3" maxLength={needsOtherDetails ? "760" : "1000"} value={form.details} onChange={updateField} placeholder="Anything else the clinic should know about your request." className="aesthetic-input mt-1.5 border-hairline focus:border-brand-deep-500 focus:ring-brand-deep-100" />
              </label>
            </fieldset>

            <div className="flex flex-col items-start justify-between gap-4 border-t border-hairline bg-canvas-muted/40 p-5 sm:flex-row sm:items-center sm:p-6">
              <div className="flex max-w-sm items-start gap-2 text-xs leading-5 text-ink-soft"><LineIcon name="payment" className="mt-0.5 h-4 w-4 shrink-0" /><p>Payment comes first. Your document is processed only after the fee is verified.</p></div>
              <p className="flex w-full items-center justify-between gap-3 text-sm text-ink sm:hidden"><span>Document fee</span><strong className="tabular-nums">{selectedPriceText}</strong></p>
              <button type="submit" disabled={submitting || visitsLoading || Boolean(visitsError) || priceRulesLoading || Boolean(priceRulesError) || Boolean(unavailableReason) || !selectedAppointment || !selectedPriceRule} className="primary-action w-full shrink-0 sm:w-auto">
                {submitting ? "Saving request…" : "Continue to payment"}
              </button>
            </div>
          </form>

          <aside aria-label="Request summary" className="surface-card min-w-0 overflow-hidden xl:sticky xl:top-24">
            <div className="flex items-center gap-3 border-b border-hairline p-5 sm:p-6">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><LineIcon name="document" /></span>
              <h2 className="font-semibold text-ink">Your request</h2>
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Document fee</p>
              <p className="mt-2 text-3xl font-semibold tracking-tight text-ink">{priceRulesLoading ? "…" : selectedPriceText}</p>
              <p className="mt-2 break-words text-sm leading-6 text-ink-soft">{form.requestType === "MEDICAL_CERTIFICATE" ? selectedCertificate.label : selectedPriceRule?.name ?? "Choose a visit and document to see the fee."}</p>
              <p className="mt-2 text-xs leading-5 text-ink-soft">{form.requestType === "MEDICAL_CERTIFICATE" && !selectedPriceRule && !priceRulesLoading ? "Fee not yet available" : "Review the fee before continuing."}</p>
              <dl className="mt-5 space-y-5 border-t border-hairline pt-5 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Related visit</dt>
                  <dd className="mt-2 break-words font-semibold leading-6 text-ink">
                    {selectedAppointment ? <>{visitDoctorName(selectedAppointment.doctor.name)}<span className="mt-1 block text-xs font-normal text-ink-soft">{displayDate(selectedAppointment.appointmentDate)} · {clinicMethodLabel(selectedAppointment.bookingPath)}</span></> : "No visit selected"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">How to get it</dt>
                  <dd className="mt-2 text-ink">{patientDeliveryLabel(form.deliveryMethod)}</dd>
                </div>
              </dl>
            </div>
            <p className="border-t border-hairline bg-canvas-muted/40 px-5 py-4 text-xs leading-5 text-ink-soft sm:px-6">
              {form.requestType === "MEDICAL_CERTIFICATE" && form.certificateKind === "PROOF_OF_VISIT" ? "Generated after verified payment. Online copies arrive in your mailbox; printed copies are collected at the hospital." : "After verified payment, your doctor prepares the document. We’ll let you know when it’s ready."}
            </p>
          </aside>
        </div>
      )}


      {trackableRequests.length > 0 ? (
        <section className="mt-8 overflow-hidden rounded-xl border border-brand-100 bg-white">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-hairline p-5 sm:p-6">
            <div>
              <p className="text-sm font-semibold text-accent-700">
                Request tracking
              </p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
                Requests needing attention
              </h2>
            </div>
            <div
              className="flex flex-wrap gap-2"
              aria-label="Filter medical requests by status"
            >
              {visibleStatusFilters.map((filter) => {
                const selected = activeStatus === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={selected}
                    data-view-tab
                    onClick={() => {
                      setActiveStatus(filter.value);
                      setSelectedRequestId("");
                      setCancelId("");
                    }}
                    className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                      selected
                        ? "border-brand-600 bg-accent-cta text-white"
                        : "border-hairline bg-white text-ink-soft hover:border-accent-400 hover:text-accent-700"
                    }`}
                  >
                    {filter.label} ({filterCount(filter.value)})
                  </button>
                );
              })}
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <div className="patient-empty-state m-5">
              No medical requests match this view.
            </div>
          ) : (
            <div className="divide-y divide-hairline">
              {filteredRequests.map((request) => (
                <MedicalRequestRow
                  key={request.id}
                  request={request}
                  onOpen={() => {
                    setSelectedRequestId(request.id);
                    setCancelId("");
                  }}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {selectedRequest
        ? createPortal(
            <MedicalRequestDetailsModal
              request={selectedRequest}
              cancelId={cancelId}
              cancelling={cancellingId === selectedRequest.id}
              onBeginCancel={setCancelId}
              onConfirmCancel={handleCancellation}
              onKeepRequest={() => setCancelId("")}
              onClose={closeRequestDetails}
            />,
            document.body,
          )
        : null}
    </section>
  );
}

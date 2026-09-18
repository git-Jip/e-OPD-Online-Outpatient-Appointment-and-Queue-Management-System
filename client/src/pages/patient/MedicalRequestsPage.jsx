import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelMedicalRequest,
  createMedicalRequest,
  getAppointments,
  getMedicalRequestPriceRules,
  getMedicalRequests,
} from "../../services/patientService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

const initialForm = {
  appointmentId: "",
  requestType: "MEDICAL_CERTIFICATE",
  otherRequestDetails: "",
  purpose: "",
  details: "",
  preferredDate: "",
};

const requestTypes = [
  { value: "MEDICAL_CERTIFICATE", label: "Medical certificate" },
  { value: "MEDICAL_ABSTRACT", label: "Medical abstract" },
  { value: "PRESCRIPTION_COPY", label: "Prescription copy" },
  { value: "LABORATORY_REQUEST", label: "Laboratory request" },
  { value: "OTHER", label: "Other request" },
];

const cancellableStatuses = ["PENDING", "IN_REVIEW"];
const statusFilters = [
  { label: "All", value: "ALL" },
  { label: "Open", value: "OPEN" },
  { label: "Ready", value: "READY_FOR_RELEASE" },
  { label: "Rejected", value: "REJECTED" },
];

function requestTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    IN_REVIEW: "border-blue-200 bg-blue-50 text-blue-800",
    READY_FOR_RELEASE: "border-emerald-200 bg-emerald-50 text-emerald-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
  };

  return tones[status] ?? "border-slate-200 bg-slate-50 text-slate-700";
}

function formatLabel(value) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function requestStatusLabel(request) {
  if (request.status !== "READY_FOR_RELEASE" || !request.payment) {
    return formatLabel(request.status);
  }

  if (!request.payment.isPosted) {
    return "Billing review";
  }

  const labels = {
    UNPAID: "Payment required",
    REJECTED: "Payment correction needed",
    PENDING_VERIFICATION: "Payment under review",
    VERIFIED: "Ready for release",
  };
  return labels[request.payment.status] ?? formatLabel(request.status);
}

function money(value) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(value ?? 0));
}

function displayDate(value) {
  if (!value) {
    return "";
  }

  return new Date(value).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function appointmentReference(appointment) {
  const visitOrder =
    appointment.bookingPath === "SCHEDULE"
      ? "Clinic queue"
      : appointment.startTime;
  return `${appointment.appointmentDate} ${visitOrder} with ${appointment.doctor.name}`;
}

function requestPrice(request) {
  if (request.payment?.isPosted) {
    return money(request.payment.amountDue);
  }

  return request.priceRule ? money(request.priceRule.amount) : "To be set";
}

function requestPaymentLabel(request) {
  if (!request.payment) return "No bill yet";
  if (!request.payment.isPosted) return "Billing review";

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
      aria-label={`View ${formatLabel(request.requestType)} request details`}
      className="group grid w-full gap-3 px-4 py-4 text-left transition hover:bg-cyan-50/60 focus-visible:bg-cyan-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500 sm:px-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(9rem,0.5fr)_minmax(10rem,0.6fr)_auto] lg:items-center lg:gap-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-100 bg-cyan-50 text-cyan-700">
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
            <h3 className="truncate font-black text-slate-950">
              {formatLabel(request.requestType)}
            </h3>
            <span
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black uppercase ${requestTone(request.status)}`}
            >
              {requestStatusLabel(request)}
            </span>
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-slate-600">
            {request.purpose}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Requested {displayDate(request.createdAt)}
          </p>
        </div>
      </div>

      <div className="pl-14 lg:pl-0">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Preferred release
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-700">
          {request.preferredDate
            ? displayDate(request.preferredDate)
            : "No preference"}
        </p>
      </div>

      <div className="pl-14 lg:pl-0">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
          Billing
        </p>
        <p className="mt-1 text-sm font-semibold text-slate-700">
          {requestPaymentLabel(request)}
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 pl-14 lg:justify-end lg:pl-0">
        <div className="lg:text-right">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
            Price
          </p>
          <p className="mt-1 text-lg font-black tabular-nums text-slate-950">
            {requestPrice(request)}
          </p>
        </div>
        <svg
          aria-hidden="true"
          className="h-5 w-5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-cyan-700"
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

  const canCancel = cancellableStatuses.includes(request.status);
  const canPay =
    request.payment?.isPosted &&
    ["UNPAID", "REJECTED"].includes(request.payment.status);

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-slate-950/55 p-2 backdrop-blur-[2px] sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="medical-request-details-title"
        className="flex max-h-[calc(100dvh-1rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/25 sm:max-h-[calc(100dvh-3rem)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100">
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
              <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                Medical request
              </p>
              <h2
                id="medical-request-details-title"
                className="mt-1 text-xl font-black tracking-tight text-slate-950"
              >
                {formatLabel(request.requestType)}
              </h2>
              <p className="mt-1 text-sm font-medium text-slate-500">
                Submitted {displayDate(request.createdAt)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close medical request details"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </header>

        <div className="min-h-0 flex-1 overscroll-contain overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)] lg:items-start">
            <div className="space-y-5">
              <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-black uppercase tracking-wide text-slate-800">
                    Request information
                  </h3>
                  <span
                    className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${requestTone(request.status)}`}
                  >
                    {requestStatusLabel(request)}
                  </span>
                </div>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Purpose
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-slate-800">
                      {request.purpose}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Preferred release
                    </dt>
                    <dd className="mt-1 text-sm font-bold text-slate-800">
                      {request.preferredDate
                        ? displayDate(request.preferredDate)
                        : "No preferred date"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Additional details
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                      {request.details || "No additional details provided."}
                    </dd>
                  </div>
                </dl>

                {request.rejectionReason ? (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-xs font-black uppercase tracking-wide text-red-700">
                      Rejection reason
                    </p>
                    <p className="mt-1 text-sm font-semibold text-red-800">
                      {request.rejectionReason}
                    </p>
                  </div>
                ) : null}
              </section>

              <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <h3 className="text-sm font-black uppercase tracking-wide text-slate-800">
                  Related visit
                </h3>
                {request.appointment ? (
                  <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                        Doctor
                      </dt>
                      <dd className="mt-1 text-sm font-bold text-slate-800">
                        {request.appointment.doctor.name}
                      </dd>
                      <dd className="mt-0.5 text-xs font-medium text-slate-500">
                        {request.appointment.doctor.specialization}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                        Appointment
                      </dt>
                      <dd className="mt-1 text-sm font-bold text-slate-800">
                        {displayDate(request.appointment.appointmentDate)}
                      </dd>
                      <dd className="mt-0.5 text-xs font-medium text-slate-500">
                        {request.appointment.bookingPath === "SCHEDULE"
                          ? "Clinic queue"
                          : `${request.appointment.startTime} - ${request.appointment.endTime}`}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-3 text-sm font-medium text-slate-500">
                    No appointment is linked to this request.
                  </p>
                )}
              </section>
            </div>

            <div className="space-y-5">
              <section className="rounded-xl border border-cyan-100 bg-cyan-50/50 p-4 sm:p-5">
                <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                  Billing summary
                </p>
                <div className="mt-3 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-500">Price</p>
                    <p className="mt-1 text-3xl font-black tabular-nums text-slate-950">
                      {requestPrice(request)}
                    </p>
                  </div>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-black text-slate-700">
                    {requestPaymentLabel(request)}
                  </span>
                </div>

                {request.payment?.isPosted ? (
                  <dl className="mt-4 grid gap-2 border-t border-cyan-100 pt-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-500">Amount due</dt>
                      <dd className="font-black tabular-nums text-slate-900">
                        {money(request.payment.amountDue)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-500">Amount paid</dt>
                      <dd className="font-black tabular-nums text-slate-900">
                        {money(request.payment.amountPaid)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-4 border-t border-cyan-100 pt-4 text-xs font-medium leading-5 text-slate-600">
                    The final bill will appear in Payments after clinic review and posting.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 p-4 sm:p-5">
                <h3 className="text-sm font-black uppercase tracking-wide text-slate-800">
                  Request activity
                </h3>
                <dl className="mt-4 grid gap-3 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Requested</dt>
                    <dd className="font-bold text-slate-800">
                      {displayDate(request.createdAt)}
                    </dd>
                  </div>
                  {request.reviewedAt ? (
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-slate-500">Reviewed</dt>
                      <dd className="font-bold text-slate-800">
                        {displayDate(request.reviewedAt)}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Last updated</dt>
                    <dd className="font-bold text-slate-800">
                      {displayDate(request.updatedAt)}
                    </dd>
                  </div>
                </dl>
              </section>

              {cancelId === request.id ? (
                <section className="rounded-xl border border-red-200 bg-red-50 p-4">
                  <p className="text-sm font-black text-red-900">
                    Cancel this medical request?
                  </p>
                  <p className="mt-1 text-xs font-medium leading-5 text-red-700">
                    It will be removed from your active request tracking.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onConfirmCancel(request.id)}
                      disabled={cancelling}
                      className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm shadow-red-600/15 disabled:opacity-50"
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

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:px-6">
          <div>
            {canCancel && cancelId !== request.id ? (
              <button
                type="button"
                onClick={() => onBeginCancel(request.id)}
                className="text-sm font-bold text-red-600 transition hover:text-red-700 hover:underline"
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
              <Link to="/patient/payments" className="primary-action">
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
  const [form, setForm] = useState(initialForm);
  const [requests, setRequests] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [priceRules, setPriceRules] = useState([]);
  const [activeStatus, setActiveStatus] = useState("ALL");
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [cancelId, setCancelId] = useState("");
  const [cancellingId, setCancellingId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function loadRequests() {
    getMedicalRequests()
      .then(setRequests)
      .catch((requestError) => setError(getApiError(requestError)));
  }

  useEffect(() => {
    loadRequests();
    getAppointments()
      .then(setAppointments)
      .catch((requestError) => setError(getApiError(requestError)));
    getMedicalRequestPriceRules()
      .then(setPriceRules)
      .catch((requestError) => setError(getApiError(requestError)));
  }, []);

  const selectedPriceRule = priceRules.find(
    (entry) => entry.requestType === form.requestType,
  )?.priceRule;
  const selectedRequestType = requestTypes.find(
    (type) => type.value === form.requestType,
  );
  const selectedAppointment = appointments.find(
    (appointment) => appointment.id === form.appointmentId,
  );
  const selectedPriceText = selectedPriceRule
    ? money(selectedPriceRule.amount)
    : "To be set by the clinic";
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
      const nextForm = { ...current, [name]: value };

      if (name === "requestType" && value !== "OTHER") {
        nextForm.otherRequestDetails = "";
      }

      return nextForm;
    });
    setError("");
    setMessage("");
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSubmitting(true);

    try {
      const { otherRequestDetails, ...requestPayload } = form;
      const trimmedOtherDetails = otherRequestDetails.trim();

      if (form.requestType === "OTHER" && trimmedOtherDetails.length < 2) {
        setError("Please specify the other medical request.");
        return;
      }

      if (form.preferredDate && form.preferredDate < today) {
        setError("Preferred release date cannot be in the past.");
        return;
      }

      await createMedicalRequest({
        ...requestPayload,
        details:
          form.requestType === "OTHER"
            ? [
                `Please specify: ${trimmedOtherDetails}`,
                requestPayload.details.trim(),
              ]
                .filter(Boolean)
                .join("\n")
            : requestPayload.details,
      });
      setForm(initialForm);
      setMessage("Medical request submitted successfully.");
      loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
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
      <div className="patient-hero-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
          Patient documents
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          Medical requests
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">
          Request certificates, abstracts, prescription copies, and other OPD
          documents for secretary review.
        </p>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 grid gap-5 2xl:grid-cols-[minmax(0,2fr)_minmax(20rem,0.85fr)]">
        <form
          id="medical-request-form"
          onSubmit={submitRequest}
          className="surface-card p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                New request
              </p>
              <h2 className="mt-1 text-xl font-black tracking-tight text-slate-950">
                Request details
              </h2>
            </div>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-black uppercase text-blue-800">
              Doctor approval
            </span>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-2">
            <label className="block text-[0.9375rem] font-bold text-slate-700">
              Request type
              <select
                name="requestType"
                value={form.requestType}
                onChange={updateField}
                className="aesthetic-input mt-1.5 border-slate-200 focus:border-blue-500 focus:ring-blue-100"
                required
              >
                {requestTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[0.9375rem] font-bold text-slate-700">
              Related appointment
              <select
                name="appointmentId"
                value={form.appointmentId}
                onChange={updateField}
                className="aesthetic-input mt-1.5 border-slate-200 focus:border-blue-500 focus:ring-blue-100"
                required
              >
                <option value="">Select appointment</option>
                {appointments.map((appointment) => (
                  <option key={appointment.id} value={appointment.id}>
                    {appointmentReference(appointment)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {form.requestType === "OTHER" ? (
            <FormField
              label="Please specify"
              name="otherRequestDetails"
              placeholder="Example: vaccination record, referral form"
              required
              minLength="2"
              maxLength="200"
              value={form.otherRequestDetails}
              onChange={updateField}
              className="mt-4 [&>span]:text-[0.9375rem]"
            />
          ) : null}

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <FormField
              label="Purpose"
              name="purpose"
              placeholder="Example: school requirement"
              required
              minLength="5"
              maxLength="500"
              value={form.purpose}
              onChange={updateField}
              className="[&>span]:text-[0.9375rem]"
            />
            <FormField
              label="Preferred release date"
              name="preferredDate"
              type="date"
              min={today}
              value={form.preferredDate}
              onChange={updateField}
              className="[&>span]:text-[0.9375rem]"
            />
          </div>

          <label className="mt-4 block text-[0.9375rem] font-bold text-slate-700">
            Additional details
            <textarea
              name="details"
              rows="4"
              maxLength={form.requestType === "OTHER" ? "760" : "1000"}
              value={form.details}
              onChange={updateField}
              placeholder="Add supporting details for the doctor and secretary, if needed."
              className="aesthetic-input mt-1.5 border-slate-200 focus:border-blue-500 focus:ring-blue-100"
            />
          </label>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="text-sm font-semibold text-slate-500">
              Displayed price is based on the active clinic price rule.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="primary-action w-full sm:w-auto"
            >
              {submitting ? "Submitting..." : "Submit request"}
            </button>
          </div>
        </form>

        <aside className="surface-card p-5 sm:p-6 2xl:sticky 2xl:top-24 2xl:self-start">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
            Request summary
          </p>
          <div className="mt-4 grid gap-px overflow-hidden rounded-xl border border-slate-100 bg-slate-100 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-1">
            <div className="bg-white p-4">
              <p className="text-[0.9375rem] font-bold text-slate-500">Document</p>
              <p className="mt-1 text-lg font-black text-slate-950">
                {selectedRequestType?.label ?? "Medical document"}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-[0.9375rem] font-bold text-slate-500">Price</p>
              <p className="mt-1 text-3xl font-black text-slate-950">
                {selectedPriceText}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-[0.9375rem] font-bold text-slate-500">
                Appointment
              </p>
              <p className="mt-1 text-base font-black leading-6 text-slate-800">
                {selectedAppointment
                  ? appointmentReference(selectedAppointment)
                  : "Select an appointment"}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-[0.9375rem] font-bold text-slate-500">
                Preferred release
              </p>
              <p className="mt-1 text-base font-black text-slate-800">
                {form.preferredDate || "No date selected"}
              </p>
            </div>
          </div>
        </aside>
      </div>

      {trackableRequests.length > 0 ? (
        <section className="mt-8 overflow-hidden rounded-xl border border-cyan-100 bg-white shadow-sm shadow-cyan-900/5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-slate-100 p-5 sm:p-6">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                Request tracking
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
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
                    onClick={() => {
                      setActiveStatus(filter.value);
                      setSelectedRequestId("");
                      setCancelId("");
                    }}
                    className={`rounded-xl border px-4 py-2 text-sm font-black transition ${
                      selected
                        ? "border-cyan-600 bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                        : "border-slate-200 bg-white text-slate-600 hover:border-cyan-300 hover:text-cyan-700"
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
            <div className="divide-y divide-slate-100">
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

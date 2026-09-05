import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FormField } from "../../components/common/FormField.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelMedicalRequest,
  createMedicalRequest,
  downloadMedicalRequestDocument,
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
  { label: "Released", value: "RELEASED" },
  { label: "Closed", value: "CLOSED" },
];

function requestTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    IN_REVIEW: "border-blue-200 bg-blue-50 text-blue-800",
    READY_FOR_RELEASE: "border-emerald-200 bg-emerald-50 text-emerald-800",
    RELEASED: "border-cyan-200 bg-cyan-50 text-cyan-800",
    REJECTED: "border-red-200 bg-red-50 text-red-700",
    CANCELLED: "border-red-200 bg-red-50 text-red-700",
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

export function MedicalRequestsPage() {
  const [form, setForm] = useState(initialForm);
  const [requests, setRequests] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [priceRules, setPriceRules] = useState([]);
  const [activeStatus, setActiveStatus] = useState("ALL");
  const [cancelId, setCancelId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState("");
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function loadRequests() {
    setLoadingRequests(true);
    getMedicalRequests()
      .then(setRequests)
      .catch((requestError) => setError(getApiError(requestError)))
      .finally(() => setLoadingRequests(false));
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
  const requestSummary = useMemo(
    () =>
      requests.reduce(
        (counts, request) => {
          counts.total += 1;
          if (["PENDING", "IN_REVIEW"].includes(request.status)) {
            counts.open += 1;
          }
          if (request.status === "READY_FOR_RELEASE") {
            counts.ready += 1;
          }
          return counts;
        },
        { total: 0, open: 0, ready: 0 },
      ),
    [requests],
  );
  const filteredRequests = useMemo(() => {
    if (activeStatus === "ALL") {
      return requests;
    }
    if (activeStatus === "OPEN") {
      return requests.filter((request) =>
        ["PENDING", "IN_REVIEW"].includes(request.status),
      );
    }
    if (activeStatus === "CLOSED") {
      return requests.filter((request) =>
        ["REJECTED", "CANCELLED"].includes(request.status),
      );
    }
    return requests.filter((request) => request.status === activeStatus);
  }, [activeStatus, requests]);

  function filterCount(filterValue) {
    if (filterValue === "ALL") {
      return requests.length;
    }
    if (filterValue === "OPEN") {
      return requestSummary.open;
    }
    if (filterValue === "CLOSED") {
      return requests.filter((request) =>
        ["REJECTED", "CANCELLED"].includes(request.status),
      ).length;
    }
    return requests.filter((request) => request.status === filterValue).length;
  }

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

    try {
      await cancelMedicalRequest(requestId);
      setCancelId("");
      setMessage("Medical request cancelled successfully.");
      loadRequests();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function downloadDocument(request) {
    setDownloadingId(request.id);
    setError("");
    try {
      const blob = await downloadMedicalRequestDocument(request.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = request.document?.fileName || "medical-request-document";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setDownloadingId("");
    }
  }

  return (
    <section className="mx-auto max-w-6xl">
      <div className="patient-hero-card">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
              Patient documents
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
              Medical requests
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:text-base">
              Request certificates, abstracts, prescription copies, and other OPD
              documents for secretary review.
            </p>
          </div>
          <dl className="grid min-w-64 grid-cols-3 gap-4 text-right">
            <div>
              <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                Total
              </dt>
              <dd className="mt-1 text-2xl font-black text-slate-950">
                {requestSummary.total}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                Open
              </dt>
              <dd className="mt-1 text-2xl font-black text-blue-700">
                {requestSummary.open}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-black uppercase tracking-wide text-slate-400">
                Ready
              </dt>
              <dd className="mt-1 text-2xl font-black text-emerald-700">
                {requestSummary.ready}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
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
            <label className="block text-sm font-bold text-slate-700">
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

            <label className="block text-sm font-bold text-slate-700">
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
              className="mt-4"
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
            />
            <FormField
              label="Preferred release date"
              name="preferredDate"
              type="date"
              min={today}
              value={form.preferredDate}
              onChange={updateField}
            />
          </div>

          <label className="mt-4 block text-sm font-bold text-slate-700">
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

        <aside className="surface-card p-5 sm:p-6 xl:sticky xl:top-24 xl:self-start">
          <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
            Request summary
          </p>
          <div className="mt-4 border-b border-slate-100 pb-4">
            <p className="text-sm font-bold text-slate-500">Document</p>
            <p className="mt-1 text-lg font-black text-slate-950">
              {selectedRequestType?.label ?? "Medical document"}
            </p>
          </div>
          <div className="border-b border-slate-100 py-4">
            <p className="text-sm font-bold text-slate-500">Price</p>
            <p className="mt-1 text-3xl font-black text-slate-950">
              {selectedPriceText}
            </p>
          </div>
          <div className="border-b border-slate-100 py-4">
            <p className="text-sm font-bold text-slate-500">Appointment</p>
            <p className="mt-1 text-sm font-black leading-6 text-slate-800">
              {selectedAppointment
                ? appointmentReference(selectedAppointment)
                : "Select an appointment"}
            </p>
          </div>
          <div className="pt-4">
            <p className="text-sm font-bold text-slate-500">Preferred release</p>
            <p className="mt-1 text-sm font-black text-slate-800">
              {form.preferredDate || "No date selected"}
            </p>
          </div>
        </aside>
      </div>

      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
              Request history
            </p>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950">
              Track document requests
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {statusFilters.map((filter) => {
              const selected = activeStatus === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setActiveStatus(filter.value)}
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

        <div className="mt-5 grid gap-4">
          {loadingRequests ? (
            <div className="patient-empty-state">Loading medical requests...</div>
          ) : requests.length === 0 ? (
            <div className="patient-empty-state">
              You have no medical requests yet.
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="patient-empty-state">
              No medical requests match this view.
            </div>
          ) : (
            filteredRequests.map((request) => (
              <article
                key={request.id}
                className="patient-card overflow-hidden bg-white"
              >
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-black text-slate-950">
                        {formatLabel(request.requestType)}
                      </p>
                      <span className={`rounded-full border px-3 py-1 text-xs font-black uppercase ${requestTone(request.status)}`}>
                        {requestStatusLabel(request)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-500">
                      Requested {displayDate(request.createdAt)}
                      {request.preferredDate
                        ? ` | Preferred ${request.preferredDate}`
                        : ""}
                    </p>
                    <p className="mt-3 font-bold text-slate-800">
                      {request.purpose}
                    </p>
                    {request.details ? (
                      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                        {request.details}
                      </p>
                    ) : null}
                  </div>
                  <div className="text-left lg:min-w-44 lg:text-right">
                    <p className="text-xs font-black uppercase tracking-wide text-slate-400">
                      Price
                    </p>
                    <p className="mt-1 text-2xl font-black text-slate-950">
                      {request.priceRule
                        ? money(request.priceRule.amount)
                        : "To be set"}
                    </p>
                  </div>
                </div>

                <dl className="mt-4 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="font-bold text-slate-400">Related visit</dt>
                    <dd className="mt-1 font-black text-slate-800">
                      {request.appointment
                        ? appointmentReference(request.appointment)
                        : "No appointment linked"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-400">Last update</dt>
                    <dd className="mt-1 font-black text-slate-800">
                      {displayDate(request.updatedAt)}
                    </dd>
                  </div>
                </dl>

                {request.cancellationReason ? (
                  <p className="mt-3 border-t border-red-100 pt-3 text-sm font-semibold text-red-600">
                    Cancelled: {request.cancellationReason}
                  </p>
                ) : null}
                {request.rejectionReason ? (
                  <p className="mt-3 border-t border-red-100 pt-3 text-sm font-semibold text-red-600">
                    Rejected: {request.rejectionReason}
                  </p>
                ) : null}

                {request.payment ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm">
                    <div>
                      <p className="font-bold text-slate-500">
                        Medical request payment
                      </p>
                      <p className="mt-1 font-black text-slate-900">
                        {request.payment.isPosted
                          ? `${money(request.payment.amountDue)} | ${formatLabel(request.payment.status)}`
                          : "Billing review"}
                      </p>
                    </div>
                    {request.payment.isPosted &&
                    ["UNPAID", "REJECTED"].includes(request.payment.status) ? (
                      <Link to="/patient/payments" className="primary-action">
                        Pay now
                      </Link>
                    ) : null}
                    {request.status === "RELEASED" && request.document ? (
                      <button
                        type="button"
                        disabled={downloadingId === request.id}
                        onClick={() => downloadDocument(request)}
                        className="primary-action disabled:opacity-50"
                      >
                        {downloadingId === request.id
                          ? "Downloading..."
                          : "Download document"}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {cancellableStatuses.includes(request.status) ? (
                  cancelId === request.id ? (
                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <p className="text-sm font-semibold text-slate-700">
                        Cancel this medical request?
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleCancellation(request.id)}
                          className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white shadow-sm shadow-red-600/15 disabled:opacity-50"
                        >
                          Confirm cancellation
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelId("");
                          }}
                          className="quiet-action"
                        >
                          Keep request
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCancelId(request.id)}
                      className="mt-4 text-sm font-bold text-red-600 hover:underline"
                    >
                      Cancel request
                    </button>
                  )
                ) : null}
              </article>
            ))
          )}
        </div>
      </section>
    </section>
  );
}

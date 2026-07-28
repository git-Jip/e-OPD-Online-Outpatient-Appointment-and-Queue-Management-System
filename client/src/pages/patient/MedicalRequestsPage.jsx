import { useEffect, useState } from "react";
import { FormField } from "../../components/common/FormField.jsx";
import { getApiError } from "../../services/api.js";
import {
  cancelMedicalRequest,
  createMedicalRequest,
  getAppointments,
  getMedicalRequests,
} from "../../services/patientService.js";

const initialForm = {
  appointmentId: "",
  requestType: "MEDICAL_CERTIFICATE",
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

function requestTone(status) {
  const tones = {
    PENDING: "border-amber-200 bg-amber-50 text-amber-800",
    IN_REVIEW: "border-blue-200 bg-blue-50 text-blue-800",
    READY: "border-emerald-200 bg-emerald-50 text-emerald-800",
    RELEASED: "border-cyan-200 bg-cyan-50 text-cyan-800",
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

export function MedicalRequestsPage() {
  const [form, setForm] = useState(initialForm);
  const [requests, setRequests] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [cancelId, setCancelId] = useState("");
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
  }, []);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setError("");
    setMessage("");
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSubmitting(true);

    try {
      await createMedicalRequest(form);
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

  return (
    <section>
      <div className="section-card">
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Patient documents
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          Medical requests
        </h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Request certificates, abstracts, prescription copies, and other OPD
          documents for staff processing.
        </p>
      </div>

      {message ? <div className="status-success mt-5">{message}</div> : null}
      {error ? <div className="status-error mt-5">{error}</div> : null}

      <form
        onSubmit={submitRequest}
        className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5"
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="block text-sm font-bold text-slate-700">
            Request type
            <select
              name="requestType"
              value={form.requestType}
              onChange={updateField}
              className="aesthetic-input mt-1.5"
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
              className="aesthetic-input mt-1.5"
            >
              <option value="">No related appointment</option>
              {appointments.map((appointment) => (
                <option key={appointment.id} value={appointment.id}>
                  {appointment.appointmentDate} {appointment.startTime} -{" "}
                  {appointment.doctor.name}
                </option>
              ))}
            </select>
          </label>
        </div>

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
            value={form.preferredDate}
            onChange={updateField}
          />
        </div>

        <label className="mt-4 block text-sm font-bold text-slate-700">
          Additional details
          <textarea
            name="details"
            rows="4"
            maxLength="1000"
            value={form.details}
            onChange={updateField}
            placeholder="Add supporting details for staff, if needed."
            className="aesthetic-input mt-1.5"
          />
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="primary-action mt-5 w-full sm:w-auto"
        >
          {submitting ? "Submitting..." : "Submit medical request"}
        </button>
      </form>

      <div className="mt-6 grid gap-4">
        {requests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cyan-200 bg-white p-8 text-center text-slate-500 shadow-sm shadow-slate-950/5">
            You have no medical requests yet.
          </div>
        ) : (
          requests.map((request) => (
            <article
              key={request.id}
              className="patient-card"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.18em] text-cyan-700">
                    Document request
                  </p>
                  <p className="text-lg font-black text-slate-950">
                    {formatLabel(request.requestType)}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    Requested {new Date(request.createdAt).toLocaleDateString()}
                    {request.preferredDate
                      ? ` - preferred ${request.preferredDate}`
                      : ""}
                  </p>
                  <p className="mt-3 font-bold text-slate-700">
                    {request.purpose}
                  </p>
                  {request.details ? (
                    <p className="mt-2 text-sm text-slate-600">
                      {request.details}
                    </p>
                  ) : null}
                  {request.appointment ? (
                    <p className="mt-2 text-sm text-slate-500">
                      Related visit: {request.appointment.appointmentDate}{" "}
                      {request.appointment.startTime} with{" "}
                      {request.appointment.doctor.name}
                    </p>
                  ) : null}
                  {request.cancellationReason ? (
                    <p className="mt-2 text-sm font-semibold text-red-600">
                      Cancelled: {request.cancellationReason}
                    </p>
                  ) : null}
                </div>
                <span className={`rounded-full border px-3 py-1 text-sm font-bold ${requestTone(request.status)}`}>
                  {formatLabel(request.status)}
                </span>
              </div>

              {cancellableStatuses.includes(request.status) ? (
                cancelId === request.id ? (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm shadow-slate-950/5">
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
  );
}

import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import { formatLongDate } from "../../utils/date.js";

function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "No visits";
}

function PatientCard({ patient, mode }) {
  const latest = patient.latestAppointment;
  const isSecretary = mode === "secretary";

  return (
    <article
      className={`rounded-xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 ${
        isSecretary
          ? "border-cyan-100 shadow-cyan-950/5 hover:border-cyan-300 hover:shadow-cyan-950/10"
          : "border-slate-200 shadow-slate-950/5 hover:border-slate-300"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-lg font-black text-slate-950">{patient.name}</p>
          <p className="mt-1 text-sm font-semibold text-slate-500">
            {patient.contactNumber} | {patient.email}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {formatLongDate(patient.dateOfBirth)}
          </p>
        </div>
        <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-black uppercase text-cyan-800">
          {patient.appointmentCount} visit{patient.appointmentCount === 1 ? "" : "s"}
        </span>
      </div>

      <div
        className={`mt-4 rounded-xl border p-4 ${
          isSecretary
            ? "border-cyan-100 bg-gradient-to-br from-cyan-50/80 to-white"
            : "border-slate-200 bg-slate-50"
        }`}
      >
        <p className="text-xs font-black uppercase tracking-wide text-slate-500">
          Latest OPD visit
        </p>
        {latest ? (
          <div className="mt-2">
            <p className="font-black text-slate-950">
              {latest.appointmentDate} | {latest.startTime}
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              {mode === "staff" && latest.doctor
                ? `${latest.doctor.name} | ${latest.doctor.specialization}`
                : formatStatus(latest.status)}
            </p>
            <p className="mt-1 text-sm text-cyan-700">
              {latest.queue
                ? `Queue #${latest.queue.queueNumber} (${latest.queue.status})`
                : formatStatus(latest.status)}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm font-semibold text-slate-500">
            No OPD visit recorded yet.
          </p>
        )}
      </div>

      <p className="mt-4 text-sm text-slate-500">
        {[patient.addressLine, patient.city, patient.province]
          .filter(Boolean)
          .join(", ") || "No address recorded"}
      </p>
    </article>
  );
}

function PatientVisitSummary({ latest, mode }) {
  if (!latest) {
    return (
      <span className="text-sm font-semibold text-slate-500">
        No OPD visit recorded yet.
      </span>
    );
  }

  return (
    <span>
      <span className="block text-slate-950">
        {latest.appointmentDate} | {latest.startTime}
      </span>
      <span className="mt-1 block text-sm text-slate-600">
        {mode === "staff" && latest.doctor
          ? `${latest.doctor.name} | ${latest.doctor.specialization}`
          : formatStatus(latest.status)}
      </span>
      <span className="mt-1 block text-sm text-cyan-700">
        {latest.queue
          ? `Queue #${latest.queue.queueNumber} (${latest.queue.status})`
          : formatStatus(latest.status)}
      </span>
    </span>
  );
}

function PatientRow({ patient, mode }) {
  const address =
    [patient.addressLine, patient.city, patient.province]
      .filter(Boolean)
      .join(", ") || "No address recorded";

  return (
    <article className="grid gap-4 border-t border-slate-100 px-5 py-4 first:border-t-0 lg:grid-cols-[1.15fr_0.95fr_1.25fr_auto] lg:items-center">
      <div className="min-w-0">
        <p className="text-slate-950">{patient.name}</p>
        <p className="mt-1 break-words text-sm text-slate-500">
          {patient.contactNumber} | {patient.email}
        </p>
      </div>

      <div className="min-w-0">
        <p className="text-sm text-slate-950">
          {formatLongDate(patient.dateOfBirth)}
        </p>
        <p className="mt-1 line-clamp-2 text-sm leading-6 text-slate-500">
          {address}
        </p>
      </div>

      <div className="min-w-0">
        <PatientVisitSummary latest={patient.latestAppointment} mode={mode} />
      </div>

      <div className="flex items-center lg:justify-end">
        <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs uppercase text-cyan-800">
          {patient.appointmentCount} visit{patient.appointmentCount === 1 ? "" : "s"}
        </span>
      </div>
    </article>
  );
}

export function PatientDirectoryPage({
  title,
  subtitle,
  mode,
  loadPatients,
  layout = "cards",
}) {
  const [patients, setPatients] = useState([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");

  const refreshPatients = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setPatients(
        await loadPatients({
          ...(submittedSearch ? { search: submittedSearch } : {}),
        }),
      );
      setLastUpdated(new Date());
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [loadPatients, submittedSearch]);

  useEffect(() => {
    refreshPatients();
  }, [refreshPatients]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        refreshPatients();
      }
    }

    window.addEventListener("focus", refreshPatients);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.removeEventListener("focus", refreshPatients);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshPatients]);

  function submitSearch(event) {
    event.preventDefault();
    setSubmittedSearch(search.trim());
  }

  return (
    <section>
      <div className={mode === "secretary" ? "secretary-hero-card" : "section-card"}>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-700">
          Patient directory
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          {title}
        </h1>
        <p className="mt-2 max-w-3xl text-slate-600">{subtitle}</p>
      </div>

      {error ? <div className="status-error mt-5">{error}</div> : null}

      <form
        onSubmit={submitSearch}
        className="mt-6 flex flex-col gap-3 rounded-xl border border-cyan-100 bg-white p-4 shadow-sm shadow-cyan-950/5 sm:flex-row"
      >
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="aesthetic-input min-w-0 flex-1"
          placeholder="Search by name, contact number, or email"
        />
        <button type="submit" className="primary-action px-6">
          Search
        </button>
        {submittedSearch ? (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setSubmittedSearch("");
            }}
            className="quiet-action"
          >
            Clear
          </button>
        ) : null}
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-600">
            {loading ? "Loading patients..." : `${patients.length} patient records`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {lastUpdated
              ? `Updated ${lastUpdated.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
              : "Waiting for first update"}
          </p>
        </div>
        <button
          type="button"
          onClick={refreshPatients}
          disabled={loading}
          className="quiet-action px-4 py-2 text-sm disabled:opacity-50"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {layout === "rows" ? (
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/5">
          <div className="hidden grid-cols-[1.15fr_0.95fr_1.25fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs uppercase tracking-wide text-slate-400 lg:grid">
            <span>Patient</span>
            <span>Birthdate and address</span>
            <span>Latest OPD visit</span>
            <span className="text-right">Visits</span>
          </div>

          {!loading && patients.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              No patients match this view.
            </div>
          ) : (
            patients.map((patient) => (
              <PatientRow key={patient.id} patient={patient} mode={mode} />
            ))
          )}
        </div>
      ) : (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          {!loading && patients.length === 0 ? (
            <div className="rounded-xl border border-dashed border-cyan-200 bg-white p-8 text-center text-slate-500 shadow-sm shadow-slate-950/5 xl:col-span-2">
              No patients match this view.
            </div>
          ) : (
            patients.map((patient) => (
              <PatientCard key={patient.id} patient={patient} mode={mode} />
            ))
          )}
        </div>
      )}
    </section>
  );
}

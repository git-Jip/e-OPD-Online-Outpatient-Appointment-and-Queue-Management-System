import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";

function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "No visits";
}

function PatientCard({ patient, mode }) {
  const latest = patient.latestAppointment;

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-lg font-black text-slate-950">{patient.name}</p>
          <p className="mt-1 text-sm font-semibold text-slate-500">
            {patient.contactNumber} | {patient.email}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Born {patient.dateOfBirth}
          </p>
        </div>
        <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-black uppercase text-cyan-800">
          {patient.appointmentCount} visit{patient.appointmentCount === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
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

export function PatientDirectoryPage({ title, subtitle, mode, loadPatients }) {
  const [patients, setPatients] = useState([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [loading, setLoading] = useState(true);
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
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [loadPatients, submittedSearch]);

  useEffect(() => {
    refreshPatients();
  }, [refreshPatients]);

  function submitSearch(event) {
    event.preventDefault();
    setSubmittedSearch(search.trim());
  }

  return (
    <section>
      <div className="section-card">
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
        className="mt-6 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5 sm:flex-row"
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

      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-slate-600">
          {loading ? "Loading patients..." : `${patients.length} patient records`}
        </p>
      </div>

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
    </section>
  );
}

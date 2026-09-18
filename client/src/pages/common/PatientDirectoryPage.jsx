import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import { formatLongDate } from "../../utils/date.js";

function formatStatus(status) {
  return status?.replaceAll("_", " ") ?? "No visits";
}

function formatAddress(patient) {
  return (
    [patient.addressLine, patient.city, patient.province, patient.postalCode]
      .filter(Boolean)
      .join(", ") || "No address recorded"
  );
}

function getInitials(name) {
  return (
    name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "P"
  );
}

function formatPatientType(patient) {
  return patient.isExistingHospitalPatient
    ? "Existing hospital patient"
    : "New hospital patient";
}

function DetailRow({ label, value }) {
  return (
    <div className="grid gap-1 border-b border-slate-100 py-2.5 last:border-b-0 xl:grid-cols-[10rem_minmax(0,1fr)] xl:gap-3">
      <dt className="text-xs font-black uppercase tracking-wide text-slate-500 xl:text-sm xl:normal-case xl:tracking-normal">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm font-bold leading-5 text-slate-950">
        {value || "Not recorded"}
      </dd>
    </div>
  );
}

function RecordSection({ title, children }) {
  return (
    <section>
      <h3 className="border-b border-slate-200 pb-2 text-sm font-black uppercase tracking-[0.16em] text-slate-500">
        {title}
      </h3>
      <dl className="mt-1">{children}</dl>
    </section>
  );
}

function LatestVisitRow({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <dt className="text-xs font-black uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-black leading-5 text-slate-950">
        {value || "Not recorded"}
      </dd>
    </div>
  );
}

function LatestVisitSummary({ latest, mode }) {
  if (!latest) {
    return (
      <p className="py-3 text-sm font-semibold text-slate-500">
        No OPD visit recorded yet.
      </p>
    );
  }

  return (
    <dl
      className={`mt-3 grid gap-3 ${
        mode === "staff" && latest.doctor
          ? "sm:grid-cols-2 xl:grid-cols-5"
          : "sm:grid-cols-2 xl:grid-cols-4"
      }`}
    >
      <LatestVisitRow
        label="Schedule"
        value={`${latest.appointmentDate} | ${latest.startTime}`}
      />
      {mode === "staff" && latest.doctor ? (
        <LatestVisitRow
          label="Doctor"
          value={`${latest.doctor.name} | ${latest.doctor.specialization}`}
        />
      ) : null}
      <LatestVisitRow
        label="Checkup concern"
        value={latest.reasonForVisit}
      />
      <LatestVisitRow label="Diagnosis" value={latest.diagnosis} />
      <LatestVisitRow label="Status" value={formatStatus(latest.status)} />
      <LatestVisitRow
        label="Queue"
        value={
          latest.queue
            ? `Queue #${latest.queue.queueNumber} (${latest.queue.status})`
            : "No queue record"
        }
      />
    </dl>
  );
}

function VisitHistory({ visits, mode }) {
  if (!visits?.length) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-500">
        No completed consultation history recorded yet.
      </p>
    );
  }

  return (
    <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
      {visits.map((visit) => (
        <article
          key={visit.id}
          className={`grid gap-3 px-4 py-3 ${
            mode === "staff"
              ? "md:grid-cols-[11rem_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)]"
              : "md:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)]"
          }`}
        >
          <div>
            <p className="text-sm font-black text-slate-950">
              {formatLongDate(visit.appointmentDate)}
            </p>
            <p className="mt-1 text-xs font-semibold text-slate-500">
              {visit.bookingPath === "SCHEDULE"
                ? "By schedule"
                : `${visit.startTime} - ${visit.endTime}`}
            </p>
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-wide text-slate-500">
              Checkup concern
            </p>
            <p className="mt-1 text-sm font-semibold leading-5 text-slate-700">
              {visit.reasonForVisit || "Not recorded"}
            </p>
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-wide text-slate-500">
              Diagnosis
            </p>
            <p className="mt-1 text-sm font-semibold leading-5 text-slate-950">
              {visit.diagnosis || "Not recorded"}
            </p>
          </div>
          {mode === "staff" ? (
            <div>
              <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                Doctor
              </p>
              <p className="mt-1 text-sm font-semibold leading-5 text-slate-700">
                {visit.doctor
                  ? `${visit.doctor.name} | ${visit.doctor.specialization}`
                  : "Not recorded"}
              </p>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function PatientRecordModal({ patient, mode, onClose, showVisitHistory }) {
  if (!patient) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/45 px-3 py-3 sm:px-5 sm:py-5">
      <section className="mx-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20 sm:max-h-[calc(100dvh-2.5rem)]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white px-4 py-3 sm:gap-4 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 text-sm font-black text-white shadow-sm shadow-blue-950/20 sm:h-14 sm:w-14 sm:text-lg">
              {getInitials(patient.name)}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-cyan-700 sm:tracking-[0.2em]">
                Patient record
              </p>
              <h2 className="mt-1 break-words text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
                {patient.name}
              </h2>
              <p className="mt-1 text-sm font-semibold text-slate-500">
                {formatPatientType(patient)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white text-lg font-black text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            aria-label="Close patient record"
            title="Close"
          >
            X
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-x-8 gap-y-5 overflow-y-auto px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <RecordSection title="Personal details">
            <DetailRow label="Contact number" value={patient.contactNumber} />
            <DetailRow label="Email address" value={patient.email} />
            <DetailRow label="Gender" value={patient.gender} />
            <DetailRow
              label="Date of birth"
              value={formatLongDate(patient.dateOfBirth)}
            />
            <DetailRow label="Address" value={formatAddress(patient)} />
          </RecordSection>

          <RecordSection title="Hospital details">
            <DetailRow label="Patient type" value={formatPatientType(patient)} />
            <DetailRow
              label="Hospital patient number"
              value={patient.hospitalPatientNumber}
            />
            <DetailRow
              label="Total OPD visits"
              value={`${patient.appointmentCount ?? 0}`}
            />
            <DetailRow
              label="Last hospital visit"
              value={
                patient.lastHospitalVisitDate
                  ? formatLongDate(patient.lastHospitalVisitDate)
                  : ""
              }
            />
            <DetailRow
              label="Previous doctor"
              value={patient.previousHospitalDoctor}
            />
          </RecordSection>

          <section className="md:col-span-2">
            <h3 className="border-b border-slate-200 pb-2 text-sm font-black uppercase tracking-[0.16em] text-slate-500">
              Latest OPD visit
            </h3>
            <LatestVisitSummary latest={patient.latestAppointment} mode={mode} />
          </section>

          {showVisitHistory ? (
            <section className="md:col-span-2">
              <h3 className="border-b border-slate-200 pb-2 text-sm font-black uppercase tracking-[0.16em] text-slate-500">
                Completed consultation history
              </h3>
              <VisitHistory visits={patient.visitHistory} mode={mode} />
            </section>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function PatientMeta({ children }) {
  if (!children) {
    return null;
  }

  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
      {children}
    </span>
  );
}

function PatientNameItem({ patient, isSelected, onClick }) {
  const latest = patient.latestAppointment;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full border-t border-slate-100 px-5 py-4 text-left transition first:border-t-0 ${
        isSelected
          ? "bg-cyan-50 text-cyan-900"
          : "bg-white text-slate-950 hover:bg-slate-50"
      }`}
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <span
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-black ${
              isSelected
                ? "bg-cyan-600 text-white"
                : "bg-slate-100 text-slate-700 group-hover:bg-cyan-100 group-hover:text-cyan-900"
            }`}
          >
            {getInitials(patient.name)}
          </span>
          <div className="min-w-0">
            <p className="break-words text-base font-black">{patient.name}</p>
            <p className="mt-1 break-words text-sm font-semibold text-slate-500">
              {patient.contactNumber || patient.email || "No contact recorded"}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 lg:justify-end">
          <PatientMeta>{formatPatientType(patient)}</PatientMeta>
          <PatientMeta>{`${patient.appointmentCount ?? 0} OPD visits`}</PatientMeta>
          {latest ? (
            <PatientMeta>{formatStatus(latest.status)}</PatientMeta>
          ) : null}
          <span className="text-sm font-black text-cyan-700 transition group-hover:text-cyan-900">
            View record
          </span>
        </div>
      </div>
    </button>
  );
}

export function PatientDirectoryPage({
  eyebrow = "Patient directory",
  title,
  subtitle,
  mode,
  loadPatients,
  showVisitHistory = false,
}) {
  const [patients, setPatients] = useState([]);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");

  const refreshPatients = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const nextPatients = await loadPatients({
        ...(submittedSearch ? { search: submittedSearch } : {}),
      });
      setPatients(nextPatients);
      setSelectedPatient((current) =>
        current
          ? nextPatients.find((patient) => patient.id === current.id) ?? null
          : null,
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
      <div className={mode === "secretary" ? "secretary-hero-card" : "module-hero-card"}>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
          {eyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
          {title}
        </h1>
        <p className="mt-2 max-w-3xl text-slate-300">{subtitle}</p>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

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

      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/5">
        {!loading && patients.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            No patients match this view.
          </div>
        ) : (
          patients.map((patient) => (
            <PatientNameItem
              key={patient.id}
              patient={patient}
              isSelected={selectedPatient?.id === patient.id}
              onClick={() => setSelectedPatient(patient)}
            />
          ))
        )}
      </div>

      <PatientRecordModal
        patient={selectedPatient}
        mode={mode}
        showVisitHistory={showVisitHistory}
        onClose={() => setSelectedPatient(null)}
      />
    </section>
  );
}

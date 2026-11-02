import { formatLongDate } from "../../utils/date.js";
import {
  formatPatientType,
  formatStatus,
  getInitials,
} from "../../utils/patientDirectory.js";

function PatientMeta({ children }) {
  if (!children) {
    return null;
  }

  return (
    <span className="inline-flex items-center rounded-full bg-canvas-muted px-2.5 py-1 text-xs font-semibold text-ink-soft">
      {children}
    </span>
  );
}

export function PatientDirectoryTableRow({ patient, mode, isSelected, onClick, leading, archived }) {
  const latestVisit = mode === "staff"
    ? (patient.visitHistory ?? []).reduce((latest, visit) => {
        if (visit.status !== "COMPLETED") return latest;
        const visitTime = `${visit.appointmentDate} ${visit.startTime ?? ""}`;
        const latestTime = latest ? `${latest.appointmentDate} ${latest.startTime ?? ""}` : "";
        return visitTime > latestTime ? visit : latest;
      }, patient.latestAppointment?.status === "COMPLETED" ? patient.latestAppointment : null)
    : patient.latestAppointment;
  const date = archived ? patient.archive?.archivedAt : latestVisit?.appointmentDate;
  const dateValue = date ? new Date(date.length === 10 ? `${date}T00:00:00+08:00` : date) : null;
  const dateLabel = dateValue && !Number.isNaN(dateValue.getTime())
    ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" }).format(dateValue)
    : mode === "staff" ? "No visits yet" : "Not recorded";
  const detailColumn = leading ? "col-start-2 xl:col-start-auto" : "";

  return (
    <div
      role="row"
      className={`grid gap-x-4 gap-y-3 border-t border-hairline px-5 py-5 transition sm:px-6 xl:items-center ${leading ? "grid-cols-[1.125rem_minmax(0,1fr)] xl:grid-cols-[1.125rem_minmax(0,1.4fr)_minmax(0,1fr)_7rem_9rem]" : "grid-cols-1 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_7rem_9rem]"} ${isSelected ? "bg-brand-50/60" : "bg-white hover:bg-canvas-soft/60"}`}
    >
      {leading ? <div role="cell" className="flex min-h-10 items-center">{leading}</div> : null}
      <div role="cell" className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-semibold text-brand-800">
          {getInitials(patient.name)}
        </span>
        <div className="min-w-0">
          <button type="button" aria-label={`View record for ${patient.name}`} onClick={onClick} className="max-w-full break-words rounded text-left text-sm font-semibold leading-6 text-ink underline-offset-4 hover:text-brand-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700">
            {patient.name}
          </button>
          {mode === "staff" ? (
            <p className="mt-1 text-xs leading-5 text-ink-soft">
              {formatPatientType(patient)}{patient.hasOnlineAccount === false ? " · Counter record" : ""}
            </p>
          ) : null}
          {archived && patient.archive?.reason ? <p className="mt-1 break-words text-xs leading-5 text-ink-soft">{patient.archive.reason}</p> : null}
        </div>
      </div>
      <div role="cell" className={`min-w-0 ${detailColumn}`}>
        <p className="text-xs text-ink-soft xl:hidden">Contact</p>
        <p className="mt-1 break-words text-sm text-ink xl:mt-0">{patient.contactNumber || "No contact recorded"}</p>
        {patient.email ? <p className="mt-1 break-all text-xs leading-5 text-ink-soft">{patient.email}</p> : null}
      </div>
      <div role="cell" className={`flex items-baseline gap-2 xl:block ${detailColumn}`}>
        <span className="text-sm font-medium tabular-nums text-ink">{patient.appointmentCount ?? 0}</span>
        <span className="text-xs text-ink-soft xl:hidden">{mode === "staff" ? "OPD" : "completed"} {patient.appointmentCount === 1 ? "visit" : "visits"}</span>
      </div>
      <div role="cell" className={`min-w-0 ${detailColumn}`}>
        <p className="text-xs text-ink-soft xl:hidden">{archived ? "Archived on" : "Latest visit"}</p>
        <p className="mt-1 text-sm text-ink xl:mt-0">{dateLabel}</p>
        {mode === "staff" && !archived && latestVisit ? <p className="mt-1 text-xs text-ink-soft">{formatStatus(latestVisit.status)}</p> : null}
        {archived ? <p className="mt-1 break-words text-xs text-ink-soft">By {patient.archive?.archivedByName ?? "a staff member"}</p> : null}
      </div>
    </div>
  );
}

/* The row used to be one big <button>. It cannot stay that way once it hosts
   an archive control: a <button> inside a <button> is invalid HTML and the
   inner one is not independently reachable by keyboard. The container is now
   plain, and the record button and the action button are siblings. */
export function PatientNameItem({ patient, isSelected, onClick, action, leading }) {
  const latest = patient.latestAppointment;
  const archive = patient.archive;

  return (
    <div
      className={`group flex items-center gap-2 border-t border-hairline pr-3 transition first:border-t-0 ${
        isSelected
          ? "bg-brand-50 text-brand-900"
          : "bg-white text-ink hover:bg-canvas-soft"
      }`}
    >
      {leading ? <span className="pl-4">{leading}</span> : null}
      <button
        type="button"
        onClick={onClick}
        className="min-w-0 flex-1 px-5 py-4 text-left"
      >
        {/* minmax(16rem,...) on the name track, not minmax(0,...): the second
            track is `auto`, which sizes to the badges' max-content -- all four
            on one line. With a 0 minimum the name track collapsed to about a
            character wide and `break-words` then wrapped the patient's name
            vertically, one letter per line. A real floor makes the badges wrap
            instead; they already carry flex-wrap.

            xl, not lg: between 1024px and 1280px the badges and a readable
            name do not fit side by side, so the row stacks there. */}
        <div className="grid gap-3 xl:grid-cols-[minmax(16rem,1fr)_auto] xl:items-center">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <span
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                isSelected
                  ? "bg-accent-cta text-white"
                  : "bg-canvas-muted text-ink group-hover:bg-brand-100 group-hover:text-brand-900"
              }`}
            >
              {getInitials(patient.name)}
            </span>
            <div className="min-w-0">
              <p className="break-words text-base font-semibold">{patient.name}</p>
              <p className="mt-1 break-words text-sm font-semibold text-ink-soft">
                {patient.contactNumber || patient.email || "No contact recorded"}
              </p>
              {archive ? (
                <p className="mt-1 break-words text-sm text-ink-soft">
                  Archived by {archive.archivedByName ?? "a staff member"} on{" "}
                  {formatLongDate(archive.archivedAt)} &mdash;{" "}
                  {archive.reason}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 xl:justify-end">
            <PatientMeta>{formatPatientType(patient)}</PatientMeta>
            {patient.hasOnlineAccount === false ? (
              <PatientMeta>Counter record</PatientMeta>
            ) : null}
            <PatientMeta>{`${patient.appointmentCount ?? 0} OPD visits`}</PatientMeta>
            {latest ? (
              <PatientMeta>{formatStatus(latest.status)}</PatientMeta>
            ) : null}
            <svg
              aria-hidden="true"
              className="h-5 w-5 shrink-0 text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-brand-700"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="m9 6 6 6-6 6"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
          </div>
        </div>
      </button>
      {action}
    </div>
  );
}

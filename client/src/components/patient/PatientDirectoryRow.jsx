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

/* The row used to be one big <button>. It cannot stay that way once it hosts
   an archive control: a <button> inside a <button> is invalid HTML and the
   inner one is not independently reachable by keyboard. The container is now
   plain, and the record button and the action button are siblings. */
export function PatientNameItem({
  patient,
  isSelected,
  onClick,
  action,
  // Sits outside the record button, so a checkbox here stays its own control.
  leading,
}) {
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
      {leading ? <div className="pl-5">{leading}</div> : null}
      <button
        type="button"
        onClick={onClick}
        className={`min-w-0 flex-1 py-4 pr-5 text-left ${leading ? "pl-3" : "pl-5"}`}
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

import { formatLongDate } from "../../utils/date.js";
import { PatientPrintActions } from "./PatientPrintActions.jsx";
import {
  formatAddress,
  formatPatientType,
  formatStatus,
  getInitials,
} from "../../utils/patientDirectory.js";

function DetailRow({ label, value }) {
  return (
    <div className="grid gap-1 border-b border-hairline py-2.5 last:border-b-0 xl:grid-cols-[10rem_minmax(0,1fr)] xl:gap-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft xl:text-sm xl:normal-case xl:tracking-normal">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm font-semibold leading-5 text-ink">
        {value || "Not recorded"}
      </dd>
    </div>
  );
}

function RecordSection({ title, children }) {
  return (
    <section>
      <h3 className="border-b border-hairline pb-2 text-sm font-medium text-ink-soft">
        {title}
      </h3>
      <dl className="mt-1">{children}</dl>
    </section>
  );
}

function LatestVisitRow({ label, value }) {
  return (
    <div className="rounded-lg border border-hairline bg-canvas-soft px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-semibold leading-5 text-ink">
        {value || "Not recorded"}
      </dd>
    </div>
  );
}

function LatestVisitSummary({ latest, mode }) {
  if (!latest) {
    return (
      <p className="py-3 text-sm font-semibold text-ink-soft">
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
        value={`${latest.appointmentDate} | ${latest.bookingPath === "SCHEDULE" ? "By schedule" : latest.startTime}`}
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
      <p className="rounded-lg border border-hairline bg-canvas-soft px-4 py-3 text-sm font-semibold text-ink-soft">
        No completed consultation history recorded yet.
      </p>
    );
  }

  return (
    <div className="mt-3 divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-white">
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
            <p className="text-sm font-semibold text-ink">
              {formatLongDate(visit.appointmentDate)}
            </p>
            <p className="mt-1 text-xs font-semibold text-ink-soft">
              {visit.bookingPath === "SCHEDULE"
                ? "By schedule"
                : `${visit.startTime} - ${visit.endTime}`}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Checkup concern
            </p>
            <p className="mt-1 text-sm font-semibold leading-5 text-ink">
              {visit.reasonForVisit || "Not recorded"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Diagnosis
            </p>
            <p className="mt-1 text-sm font-semibold leading-5 text-ink">
              {visit.diagnosis || "Not recorded"}
            </p>
          </div>
          {mode === "staff" ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Doctor
              </p>
              <p className="mt-1 text-sm font-semibold leading-5 text-ink">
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

export function PatientRecordModal({ patient, mode, onClose, showVisitHistory, accountConnection, attendance }) {
  if (!patient) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-hero/45 px-3 py-3 sm:px-5 sm:py-5">
      <section role="dialog" aria-modal="true" aria-label={`Patient record for ${patient.name}`} className="mx-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-hairline bg-white sm:max-h-[calc(100dvh-2.5rem)]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-hairline bg-white px-4 py-3 sm:gap-4 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent-cta text-sm font-semibold text-white sm:h-14 sm:w-14 sm:text-lg">
              {getInitials(patient.name)}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-accent-700 sm:tracking-[0.2em]">
                Patient record
              </p>
              <h2 className="mt-1 break-words text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                {patient.name}
              </h2>
              <p className="mt-1 text-sm font-semibold text-ink-soft">
                {formatPatientType(patient)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-hairline bg-white text-lg font-semibold text-ink-soft transition hover:border-danger-200 hover:bg-danger-50 hover:text-danger-700"
            aria-label="Close patient record"
            title="Close"
          >
            X
          </button>
        </div>

        <div className="min-h-0 flex-auto overflow-y-auto px-4 py-4 sm:px-5">
          <PatientRecordDetails
            patient={patient}
            mode={mode}
            showVisitHistory={showVisitHistory}
            accountConnection={accountConnection}
            attendance={attendance}
          />
        </div>
        <footer className="flex shrink-0 justify-end border-t border-hairline bg-white px-4 py-3 sm:px-5">
          <PatientPrintActions key={patient.id} patient={patient} />
        </footer>
      </section>
    </div>
  );
}

export function PatientRecordDetails({ patient, mode, showVisitHistory, accountConnection, attendance }) {
  return (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <RecordSection title="Personal details">
        <DetailRow label="Contact number" value={patient.contactNumber} />
        <DetailRow
          label="Online account"
          value={
            patient.email || "Not yet linked to an online account"
          }
        />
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

      {attendance ? <div className="md:col-span-2">{attendance}</div> : null}

      <section className="md:col-span-2">
        <h3 className="border-b border-hairline pb-2 text-sm font-medium text-ink-soft">
          Latest OPD visit
        </h3>
        <LatestVisitSummary latest={patient.latestAppointment} mode={mode} />
      </section>

      {showVisitHistory ? (
        <section className="md:col-span-2">
          <h3 className="border-b border-hairline pb-2 text-sm font-medium text-ink-soft">
            Completed consultation history
          </h3>
          <VisitHistory visits={patient.visitHistory} mode={mode} />
        </section>
      ) : null}

      {accountConnection ? <div className="md:col-span-2">{accountConnection}</div> : null}
    </div>
  );
}


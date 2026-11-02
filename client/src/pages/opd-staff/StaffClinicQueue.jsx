import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { formatLongDate } from "../../utils/date.js";
import { formatStatusLabel } from "../../utils/statusTone.js";

const activeStatuses = new Set(["WAITING", "CALLED", "SERVING", "SKIPPED"]);
const priorityLabels = {
  PENDING: "Pending verification",
  APPROVED: "Approved",
  REJECTED: "Not approved",
};
const clinicStatusClasses = {
  OPEN: "border-success-200 bg-success-50 text-success-800",
  PAUSED: "border-pending-200 bg-pending-50 text-pending-800",
  CLOSED: "border-hairline bg-canvas-soft text-ink-soft",
};
const rowClasses = "cursor-pointer transition hover:bg-canvas-soft/70";
const rowButtonClasses = "min-h-11 w-full rounded-md text-left font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700";

function activeEntries(session) {
  // Filtering keeps the full board order supplied by the server intact.
  return (session?.entries ?? []).filter((entry) =>
    entry.appointment?.bookingPath === "SCHEDULE" && activeStatuses.has(entry.status),
  );
}

function matchesPatient(entry, search) {
  return !search || [entry.patient?.name, entry.patient?.contactNumber]
    .some((value) => String(value ?? "").toLowerCase().includes(search));
}

function ClinicStatus({ session }) {
  if (!session) return <span className="text-sm text-ink-soft">No queue yet</span>;

  return (
    <span className={`inline-flex w-fit rounded-full border px-2.5 py-1 text-xs font-semibold uppercase ${clinicStatusClasses[session.status] ?? clinicStatusClasses.CLOSED}`}>
      {formatStatusLabel(session.status)}
    </span>
  );
}

function PatientSummary({ entry }) {
  if (!entry) return <span className="text-ink-soft">—</span>;

  return (
    <div className="min-w-0">
      <p className="break-words font-medium text-ink">{entry.patient?.name || "Patient"}</p>
      <p className="mt-1 text-xs text-ink-soft">{entry.appointment?.bookingPath === "APPOINTMENT" ? "By appointment" : `Queue ${entry.queueNumber ?? "—"}`}</p>
    </div>
  );
}

function Priority({ priority }) {
  if (!priority) return <span className="text-sm text-ink-soft">Regular</span>;

  return (
    <div className="space-y-1.5">
      <p className="text-sm text-ink">{formatStatusLabel(priority.category)}</p>
      <StatusBadge kind="priority" status={priority.status} label={priorityLabels[priority.status]} />
    </div>
  );
}

function EmptyQueue({ title, description }) {
  return (
    <div className="flex flex-col items-center px-5 py-12 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-canvas-soft text-ink-soft">
        <LineIcon name="queue" className="h-5 w-5" />
      </span>
      <h3 className="mt-4 text-base font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">{description}</p> : null}
    </div>
  );
}

export function StaffClinicQueue({
  sessions = [],
  doctors = [],
  doctorId = "",
  specialization = "ALL",
  patientSearch = "",
  date,
  today,
  onDoctorSelect,
  onOpenEntry,
}) {
  const search = patientSearch.trim().toLowerCase();
  const sessionsByDoctor = new Map(sessions.map((session) => [session.doctor.id, session]));
  const doctorsById = new Map(doctors.map((doctor) => [doctor.id, doctor]));
  for (const session of sessions) {
    doctorsById.set(session.doctor.id, { ...doctorsById.get(session.doctor.id), ...session.doctor });
  }
  const matchingDoctors = Array.from(doctorsById.values()).filter((doctor) =>
    !specialization || specialization === "ALL" || doctor.specialization === specialization,
  );
  const selectedDoctor = matchingDoctors.find((doctor) => doctor.id === doctorId);

  if (!doctorId) {
    const clinics = matchingDoctors.map((doctor) => {
      const session = sessionsByDoctor.get(doctor.id);
      const entries = activeEntries(session);
      return {
        doctor,
        session,
        entries,
        current: session?.currentPatient ?? entries.find((entry) => ["CALLED", "SERVING"].includes(entry.status)),
        next: entries.find((entry) => entry.status === "WAITING"),
      };
    }).filter((clinic) => !search || (clinic.current && matchesPatient(clinic.current, search)) || clinic.entries.some((entry) => matchesPatient(entry, search)));

    return (
      <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-hairline bg-white">
        {!clinics.length ? (
          <EmptyQueue title="No clinics match these filters" description="Try another specialization or patient search." />
        ) : (
          <div className="max-w-full overflow-x-auto">
            <table className="w-full min-w-[42rem] table-fixed text-left text-sm">
              <caption className="sr-only">Clinic queues. Select a doctor to view the queue.</caption>
              <thead className="border-b border-hairline bg-canvas-soft/70 text-xs font-semibold uppercase tracking-wide text-ink-soft">
                <tr>
                  <th scope="col" className="w-[30%] px-5 py-3">Doctor</th>
                  <th scope="col" className="w-[25%] px-5 py-3">Now serving</th>
                  <th scope="col" className="w-[25%] px-5 py-3">Next waiting</th>
                  <th scope="col" className="w-[20%] px-5 py-3">Clinic status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {clinics.map(({ doctor, session, current, next }) => (
                  <tr key={doctor.id} onClick={() => onDoctorSelect(doctor.id)} className={rowClasses}>
                    <td className="px-5 py-3 align-top">
                      <button type="button" className={rowButtonClasses} onClick={(event) => { event.stopPropagation(); onDoctorSelect(doctor.id); }} aria-label={`View clinic queue for ${doctor.name}`}>
                        <span className="block break-words">{doctor.name}</span>
                        <span className="mt-1 block break-words text-xs font-normal text-ink-soft">{doctor.specialization || "Specialization not recorded"}</span>
                      </button>
                    </td>
                    <td className="px-5 py-4 align-top"><PatientSummary entry={current} /></td>
                    <td className="px-5 py-4 align-top"><PatientSummary entry={next} /></td>
                    <td className="px-5 py-4 align-top"><ClinicStatus session={session} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (!selectedDoctor) {
    return (
      <div className="min-w-0 rounded-xl border border-hairline bg-white">
        <EmptyQueue title="No clinic matches these filters" description="Choose another doctor or specialization." />
      </div>
    );
  }

  const session = sessionsByDoctor.get(selectedDoctor.id);
  const entries = activeEntries(session);
  const current = session?.currentPatient ?? entries.find((entry) => ["CALLED", "SERVING"].includes(entry.status));
  const visibleEntries = entries.filter((entry) => matchesPatient(entry, search));

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-hairline bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold text-ink">{selectedDoctor.name}</h2>
          <p className="mt-1 break-words text-sm text-ink-soft">
            {selectedDoctor.specialization || "Specialization not recorded"}
            {selectedDoctor.roomNumber ? ` · Room ${selectedDoctor.roomNumber}` : ""}
          </p>
          <p className="mt-1 text-xs text-ink-soft">
            {date === today ? "Today" : date ? formatLongDate(date) : "Selected date"} · View only
          </p>
        </div>
        <ClinicStatus session={session} />
      </header>

      {session ? (
        <section aria-label="Current patient" className="border-b border-hairline bg-canvas-soft/50 px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Current patient</p>
          {current ? (
            <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-3">
              <button type="button" className="min-h-11 min-w-0 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700" onClick={() => onOpenEntry(current, session)} aria-label={`View queue entry for ${current.patient?.name || "patient"}`}>
                <span className="block break-words font-semibold text-ink">{current.patient?.name || "Patient"}</span>
                <span className="mt-1 block break-words text-sm text-ink-soft">{current.appointment?.bookingPath === "APPOINTMENT" ? "By appointment" : `Queue ${current.queueNumber ?? "—"}`} · {current.patient?.contactNumber || "No contact recorded"}</span>
              </button>
              <StatusBadge kind="queue" status={current.status} />
            </div>
          ) : <p className="mt-2 text-sm text-ink-soft">No patient is currently called or serving.</p>}
        </section>
      ) : null}

      {!visibleEntries.length ? (
        <EmptyQueue
          title={search ? "No patients match your search" : session ? "No patients waiting in this queue" : "No queue yet"}
          description={search ? "Try another patient name or contact number." : "By-schedule patients and walk-ins appear here after joining the clinic queue."}
        />
      ) : (
        <div className="max-w-full overflow-x-auto">
          <table className="w-full min-w-[36rem] table-fixed text-left text-sm">
            <caption className="sr-only">By-schedule clinic queue in serving order. Select a patient to view details.</caption>
            <thead className="border-b border-hairline bg-canvas-soft/70 text-xs font-semibold uppercase tracking-wide text-ink-soft">
              <tr>
                <th scope="col" className="w-[15%] px-5 py-3">Queue no.</th>
                <th scope="col" className="w-[35%] px-5 py-3">Patient / contact</th>
                <th scope="col" className="w-[28%] px-5 py-3">Priority</th>
                <th scope="col" className="w-[22%] px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {visibleEntries.map((entry) => (
                <tr key={entry.id} className={rowClasses} onClick={() => onOpenEntry(entry, session)}>
                  <td className="px-5 py-4 align-top font-semibold text-ink">{entry.queueNumber ?? "—"}</td>
                  <td className="px-5 py-3 align-top">
                    <button type="button" className={rowButtonClasses} onClick={(event) => { event.stopPropagation(); onOpenEntry(entry, session); }} aria-label={`View queue entry for ${entry.patient?.name || "patient"}`}>
                      <span className="block break-words">{entry.patient?.name || "Patient"}</span>
                      <span className="mt-1 block break-words text-xs font-normal text-ink-soft">{entry.patient?.contactNumber || "No contact recorded"}</span>
                    </button>
                  </td>
                  <td className="px-5 py-4 align-top"><Priority priority={entry.priority} /></td>
                  <td className="px-5 py-4 align-top"><StatusBadge kind="queue" status={entry.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

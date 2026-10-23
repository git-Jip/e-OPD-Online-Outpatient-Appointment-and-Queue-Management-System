import { StatusBadge } from "../components/common/StatusBadge.jsx";
import { formatStatusLabel } from "../utils/statusTone.js";
import { ClinicalVisit } from "./ClinicalVisit.jsx";

const queueActions = {
  WAITING: [["CALLED", "Call patient"], ["SKIPPED", "Skip"], ["CANCELLED", "Cancel"]],
  CALLED: [["SERVING", "Serve now"], ["SKIPPED", "Skip"], ["CANCELLED", "Cancel"]],
  SERVING: [["CANCELLED", "Cancel"]],
  SKIPPED: [["CALLED", "Call patient"], ["CANCELLED", "Cancel"]],
};
const categories = [["SENIOR_CITIZEN", "Senior citizen"], ["PERSON_WITH_DISABILITY", "PWD"], ["PREGNANT", "Pregnant"]];
const fieldClass = "mt-1 w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-ink disabled:opacity-50";
const actionClass = "quiet-action px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50";

// The parent owns confirmed snapshots, command identity and transient form state.
export function QueueBoard({ snapshot, roleCode, onCommand, busy, disabled, draft = {}, onDraftChange }) {
  if (!snapshot) return <p className="text-sm text-ink-soft">Waiting for the confirmed local queue.</p>;
  const { entries = [], arrivals = [], patients = [], schedules = [], session } = snapshot;
  const secretary = roleCode === "DOCTOR_SECRETARY";
  const canReceive = secretary || roleCode === "OPD_STAFF";
  const locked = Boolean(disabled || busy);
  const open = session?.status === "OPEN";
  const updateDraft = (field, value) => onDraftChange(current => ({ ...current, [field]: value }));
  const updateRowDraft = (field, id, value) => onDraftChange(current => ({
    ...current, [field]: { ...current[field], [id]: value },
  }));
  const selectedSchedule = schedules.find(schedule => schedule.id === draft.scheduleId);
  const walkInReady = patients.some(patient => patient.id === draft.patientId) && selectedSchedule &&
    draft.startTime && draft.endTime && draft.startTime < draft.endTime && draft.reasonForVisit?.trim();

  return (
    <div className="space-y-6" aria-busy={Boolean(busy)}>
      <section className="rounded-2xl border border-hairline bg-white" aria-label="Shared local queue">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-ink">Shared queue</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Now serving: {session?.currentlyServingNumber ?? "—"}
              {session ? ` · ${formatStatusLabel(session.status)}` : " · No queue session"}
            </p>
          </div>
          {secretary && ["OPEN", "PAUSED"].includes(session?.status) ? (
            <button type="button" disabled={locked} className={actionClass}
              onClick={() => onCommand({ action: "SESSION_STATUS", status: open ? "PAUSED" : "OPEN" })}>
              {open ? "Pause queue" : "Resume queue"}
            </button>
          ) : null}
        </header>
        {!entries.length ? <p className="px-5 py-6 text-sm text-ink-soft">No patients in this queue.</p> : (
          <ol className="divide-y divide-hairline">
            {entries.map(entry => {
              const hasOtherActive = entries.some(other => other.id !== entry.id && ["CALLED", "SERVING"].includes(other.status));
              const inLine = ["WAITING", "CALLED"].includes(entry.status);
              const note = draft.priorityNoteById?.[entry.id] ?? "";
              const category = draft.priorityCategoryById?.[entry.id] ?? "SENIOR_CITIZEN";
              const numberClass = entry.priority?.status === "APPROVED"
                ? "border-accent-200 bg-accent-50 text-accent-700" : "border-hairline bg-canvas-soft text-ink";
              return (
                <li key={entry.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[3rem_minmax(0,1fr)]">
                  <span aria-label={`Queue number ${entry.queueNumber}`}
                    className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${numberClass}`}>
                    {entry.queueNumber}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words font-semibold text-ink">{entry.name}</h3>
                      <StatusBadge kind="queue" status={entry.status} />
                      {entry.priority ? <StatusBadge kind="priority" status={entry.priority.status}
                        label={`${formatStatusLabel(entry.priority.category)} · ${formatStatusLabel(entry.priority.status)}`} /> : null}
                    </div>
                    <p className="mt-1 text-sm text-ink-soft">{entry.startTime} – {entry.endTime}</p>
                    {secretary ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {(queueActions[entry.status] ?? []).map(([status, label]) => (
                          <button key={status} type="button" className={actionClass}
                            disabled={locked || (status === "CALLED" && !open) || (["CALLED", "SERVING"].includes(status) && hasOtherActive)}
                            aria-label={`${label}: ${entry.name}, queue ${entry.queueNumber}`}
                            onClick={() => onCommand({ action: "QUEUE_STATUS", entryId: entry.id, status })}>
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <ClinicalVisit entry={entry} roleCode={roleCode} locked={locked} onCommand={onCommand} draft={draft} onDraftChange={onDraftChange} />
                    {secretary && inLine && !entry.priority ? (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <label className="min-w-0 flex-1 text-sm text-ink-soft">
                          Priority category for queue {entry.queueNumber}
                          <select className={fieldClass} value={category} disabled={locked}
                            onChange={event => updateRowDraft("priorityCategoryById", entry.id, event.target.value)}>
                            {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <button type="button" className={actionClass} disabled={locked}
                          onClick={() => onCommand({ action: "PRIORITY_REQUEST", entryId: entry.id, category })}>
                          Request priority
                        </button>
                      </div>
                    ) : null}
                    {secretary && inLine && entry.priority?.status === "PENDING" ? (
                      <div className="mt-3 space-y-2">
                        <label className="block text-sm text-ink-soft">
                          Priority verification note for queue {entry.queueNumber}
                          <input className={fieldClass} value={note} maxLength={500} disabled={locked}
                            onChange={event => updateRowDraft("priorityNoteById", entry.id, event.target.value)} />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {["APPROVED", "REJECTED"].map(decision => (
                            <button key={decision} type="button" className={actionClass}
                              disabled={locked || (decision === "REJECTED" && note.trim().length < 3)}
                              aria-label={`${decision === "APPROVED" ? "Approve" : "Reject"} priority: queue ${entry.queueNumber}`}
                              onClick={() => onCommand({ action: "PRIORITY_REVIEW", entryId: entry.id, decision, note })}>
                              {decision === "APPROVED" ? "Approve priority" : "Reject priority"}
                            </button>
                          ))}
                        </div>
                        <p className="text-xs text-ink-soft">Rejection requires a note of at least 3 characters.</p>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {canReceive ? (
        <section className="rounded-2xl border border-hairline bg-white p-5" aria-label="Prepared arrivals">
          <h2 className="text-lg font-semibold text-ink">Prepared appointments</h2>
          {!arrivals.length ? <p className="mt-3 text-sm text-ink-soft">No prepared appointments awaiting arrival.</p> : (
            <ul className="mt-3 divide-y divide-hairline">
              {arrivals.map(appointment => (
                <li key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-ink">{appointment.name}</p>
                    <p className="mt-1 text-sm text-ink-soft">{appointment.startTime} – {appointment.endTime}</p>
                    <StatusBadge className="mt-2" kind="appointment" status={appointment.status} />
                  </div>
                  <button type="button" disabled={locked} className={actionClass}
                    aria-label={`Mark arrived: ${appointment.name}, ${appointment.startTime}`}
                    onClick={() => onCommand({ action: "ARRIVE", appointmentId: appointment.id })}>Mark arrived</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {canReceive ? (
        <form className="rounded-2xl border border-hairline bg-white p-5" onSubmit={event => {
          event.preventDefault();
          if (!locked && walkInReady) onCommand({ action: "WALK_IN", patientId: draft.patientId, scheduleId: draft.scheduleId,
            startTime: draft.startTime, endTime: draft.endTime, reasonForVisit: draft.reasonForVisit.trim() });
        }}>
          <h2 className="text-lg font-semibold text-ink">Existing patient walk-in</h2>
          <p className="mt-1 text-sm text-ink-soft">Only patients and schedules prepared for this clinic are available.</p>
          <fieldset disabled={locked} className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
            <legend className="sr-only">Prepared patient visit</legend>
            <label className="min-w-0 text-sm text-ink-soft">Patient
              <select required className={fieldClass} value={draft.patientId ?? ""} onChange={event => updateDraft("patientId", event.target.value)}>
                <option value="">Select a prepared patient</option>
                {patients.map(patient => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm text-ink-soft">Schedule
              <select required className={fieldClass} value={draft.scheduleId ?? ""} onChange={event => updateDraft("scheduleId", event.target.value)}>
                <option value="">Select a prepared schedule</option>
                {schedules.map(schedule => <option key={schedule.id} value={schedule.id}>{schedule.startTime} – {schedule.endTime}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm text-ink-soft">Start time
              <input required className={fieldClass} type="time" value={draft.startTime ?? ""}
                min={selectedSchedule?.startTime} max={selectedSchedule?.endTime}
                onChange={event => updateDraft("startTime", event.target.value)} />
            </label>
            <label className="min-w-0 text-sm text-ink-soft">End time
              <input required className={fieldClass} type="time" value={draft.endTime ?? ""}
                min={draft.startTime || selectedSchedule?.startTime} max={selectedSchedule?.endTime}
                onChange={event => updateDraft("endTime", event.target.value)} />
            </label>
            <label className="min-w-0 text-sm text-ink-soft sm:col-span-2">Reason for visit
              <textarea required className={fieldClass} rows={2} maxLength={1000} value={draft.reasonForVisit ?? ""}
                onChange={event => updateDraft("reasonForVisit", event.target.value)} />
            </label>
            <button type="submit" disabled={locked || !walkInReady} className="primary-action px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50">
              Add existing patient visit
            </button>
          </fieldset>
        </form>
      ) : null}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import { CancellationReasonField } from "../../components/appointments/CancellationReasonField.jsx";
import { DiagnosisInput } from "../../components/common/DiagnosisInput.jsx";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { AppointmentPatientButton, AppointmentPatientDialog } from "../../components/patient/AppointmentPatientDialog.jsx";
import { LineIcon } from "../../components/navigation/LineIcon.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { usePwaOfflineStatus } from "../../hooks/usePwaOfflineStatus.js";
import { isPwaOfflineMode } from "../../services/pwaOffline/index.js";
import { offlineDoctorCompletionTarget } from "../../../../shared/queueOrder.js";
import { getApiError } from "../../services/api.js";
import {
  cancelDoctorAppointmentsByDate,
  completeOfflineDoctorConsultation,
  finishDoctorAppointmentConsultation,
  getDoctorAppointments,
  saveDoctorAppointmentDiagnosis,
} from "../../services/doctorModuleService.js";
import { getHospitalDateText } from "../../utils/appointmentCheckInWindow.js";
import { formatLongDate } from "../../utils/date.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";
const cancellableStatuses = new Set(["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"]);

function QueuePatient({ appointment, nextQueueId, onDiagnosisSaved, onOpenPatient, readOnly, offline, offlineEligible, onEditingChange }) {
  const { queue, patient } = appointment;
  const [editing, setEditing] = useState(false);
  const [diagnosis, setDiagnosis] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canRecordDiagnosis = !readOnly && (offline ? offlineEligible : appointment.status === "IN_CONSULTATION" && queue?.status === "SERVING");
  const savingRef = useRef(false);

  useEffect(() => {
    if (!canRecordDiagnosis && !editing) {
      setEditing(false);
      setDiagnosis("");
      setError("");
    }
  }, [canRecordDiagnosis, editing]);

  async function finishConsultation(diagnosisToSave) {
    if (!canRecordDiagnosis || appointment.appointmentDate.slice(0, 10) < getHospitalDateText() || savingRef.current) return;
    if (diagnosisToSave !== undefined && diagnosisToSave.length < 3) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      if (offline) {
        await completeOfflineDoctorConsultation(appointment.id, diagnosisToSave);
      } else if (diagnosisToSave === undefined) {
        await finishDoctorAppointmentConsultation(appointment.id);
      } else {
        await saveDoctorAppointmentDiagnosis(appointment.id, diagnosisToSave, { finishConsultation: true });
      }
      setEditing(false);
      onEditingChange(appointment.id, false);
      await onDiagnosisSaved();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  const numberTone = !queue
    ? "border-pending-200 bg-white text-pending-800"
    : queue.priority?.status === "APPROVED"
      ? "border-accent-200 bg-accent-50 text-accent-700"
      : "border-brand-100 bg-brand-50 text-brand-800";
  return (
    <article className={`grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 gap-y-3 px-5 py-5 transition sm:px-6 xl:grid-cols-[3rem_minmax(0,1fr)_auto] xl:items-center ${queue?.status === "SERVING" ? "bg-brand-50/60" : queue ? "hover:bg-canvas-soft/70" : "bg-pending-50/30"}`}>
      <div className={`grid h-11 w-11 place-items-center rounded-lg border text-xl font-semibold ${numberTone}`}>
        {queue?.queueNumber ?? "--"}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words font-semibold text-ink">
            <AppointmentPatientButton appointment={appointment} onOpen={onOpenPatient} />
          </h3>
          {queue && queue.status !== "WAITING" ? <StatusBadge kind="queue" status={queue.status} label={queue.status === "SERVING" && !readOnly ? "Now serving" : undefined} /> : null}
          {!queue ? (
            <StatusBadge kind="appointment" status={appointment.status} label={appointment.status === "CONFIRMED" ? "Awaiting arrival" : "Checked in"} />
          ) : null}
          {!readOnly && queue && queue.id === nextQueueId ? <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold uppercase text-brand-800">Next up</span> : null}
        </div>
        <p className="mt-2 break-words text-sm text-ink-soft">{patient.contactNumber || "No contact recorded"}</p>
        {appointment.reasonForVisit ? <p className="mt-2 break-words text-sm text-ink-soft">{appointment.reasonForVisit}</p> : null}
        {appointment.diagnosis ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink"><span className="font-semibold">Diagnosis:</span> {appointment.diagnosis}</p> : null}
        {error ? <p role="alert" className="status-error">{error}</p> : null}
      </div>
      {canRecordDiagnosis && !editing ? (
        <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-2 xl:col-start-auto xl:justify-end">
          <button type="button" onClick={() => { setDiagnosis(appointment.diagnosis ?? ""); setEditing(true); onEditingChange(appointment.id, true); setError(""); }} disabled={saving} className="primary-action px-4 py-2 text-sm disabled:opacity-60">
            {appointment.diagnosis ? "Edit diagnosis" : "Record diagnosis"}
          </button>
          <button type="button" onClick={() => finishConsultation()} disabled={saving} aria-busy={saving} className="quiet-action px-4 py-2 text-sm disabled:opacity-60">
            {saving ? "Finishing..." : "Finish"}
          </button>
        </div>
      ) : null}
      {editing ? (
          <form onSubmit={(event) => { event.preventDefault(); finishConsultation(diagnosis.trim()); }} className="col-start-2 min-w-0 rounded-xl border border-hairline bg-white p-4 xl:col-span-2">
            <p className="mb-3 text-sm text-ink-soft">Saving the diagnosis finishes this consultation and moves the visit to history.</p>
            {!canRecordDiagnosis ? <p role="status" className="mb-3 text-sm text-pending-800">The queue or connection changed. Your entered diagnosis is kept here. Review the current queue status before saving.</p> : null}
            <DiagnosisInput value={diagnosis} onChange={(event) => setDiagnosis(event.target.value)} disabled={saving} />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" disabled={!canRecordDiagnosis || saving || diagnosis.trim().length < 3} className="primary-action px-4 py-2 text-sm disabled:opacity-60">
                {saving ? "Saving..." : "Save diagnosis and finish"}
              </button>
              <button type="button" onClick={() => { setEditing(false); onEditingChange(appointment.id, false); setError(""); }} disabled={saving} className="quiet-action px-4 py-2 text-sm disabled:opacity-60">Cancel</button>
            </div>
          </form>
      ) : null}
    </article>
  );
}

export function DoctorQueuePage() {
  usePwaOfflineStatus();
  const offline = isPwaOfflineMode();
  const [date, setDate] = useState(getHospitalDateText);
  const [patientAppointment, setPatientAppointment] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [editingId, setEditingId] = useState("");
  const onEditingChange = useCallback((id, editing) => setEditingId(current => editing ? id : current === id ? "" : current), []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [cancelDate, setCancelDate] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancellationError, setCancellationError] = useState("");
  const cancellingRef = useRef(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [today, setToday] = useState(getHospitalDateText);
  const selectedDateRef = useRef(date);
  const mountedRef = useRef(false);
  const requestRef = useRef(0);

  const loadQueue = useCallback(async () => {
    if (!mountedRef.current || date !== selectedDateRef.current) return;
    setToday(getHospitalDateText());
    const request = ++requestRef.current;
    try {
      const result = await getDoctorAppointments({ date });
      if (!mountedRef.current || request !== requestRef.current) return;
      setAppointments(result.appointments);
      setHasLoaded(true);
      setError("");
    } catch (requestError) {
      if (mountedRef.current && request === requestRef.current) setError(getApiError(requestError));
    } finally {
      if (mountedRef.current && request === requestRef.current) setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    mountedRef.current = true;
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
      window.clearInterval(timer);
    };
  }, [loadQueue]);
  useRealtimeRefresh(loadQueue);

  const scheduleAppointments = appointments.filter((appointment) => appointment.bookingPath === "SCHEDULE");
  const queueAppointments = offline ? appointments : appointments.filter(appointment =>
    appointment.bookingPath === "SCHEDULE" || appointment.id === editingId);
  const { queued, nextWaiting } = summarizeSecretaryQueue(queueAppointments);
  const awaitingQueue = scheduleAppointments.filter((appointment) =>
    !appointment.queue && ["CONFIRMED", "CHECKED_IN"].includes(appointment.status),
  ).sort((left, right) => left.startTime.localeCompare(right.startTime));
  // Booked patients are monitored in Appointments, as on the secretary's board.
  const remainingCount = scheduleAppointments.filter((appointment) => cancellableStatuses.has(appointment.status)).length;
  const queueSession = queued.find((appointment) => appointment.queue.session)?.queue.session;
  const offlineTarget = offline && date === today ? offlineDoctorCompletionTarget(
    appointments.filter(appointment => appointment.queue && appointment.appointmentDate.slice(0, 10) === today)
      .map(appointment => ({ ...appointment.queue, appointment, priorityRequest: appointment.queue.priority })), queueSession,
  ) : null;
  const isPastDate = date < today;
  const visibleQueue = queued.filter((appointment) => isPastDate || appointment.id === editingId ||
    (appointment.status !== "COMPLETED" && appointment.queue.status !== "COMPLETED"));
  const hasQueueRecords = visibleQueue.length > 0 || awaitingQueue.length > 0;

  async function cancelRemainingQueue() {
    const reason = cancellationReason.trim();
    if (!cancelDate || cancelDate < getHospitalDateText() || cancellingRef.current || !reason) return;
    cancellingRef.current = true;
    setCancelling(true);
    setCancellationError("");
    try {
      const result = await cancelDoctorAppointmentsByDate({
        appointmentDate: cancelDate,
        bookingPath: "SCHEDULE",
        reason,
      });
      setCancelDate("");
      setMessage(`${result.cancelledAppointments} remaining queue visits cancelled. Patients will be notified.`);
      await loadQueue();
    } catch (requestError) {
      setCancellationError(getApiError(requestError));
    } finally {
      cancellingRef.current = false;
      setCancelling(false);
    }
  }

  return (
    <section>
      <div className="mb-8 flex flex-col gap-5 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800">
            <LineIcon name="queue" className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-ink">Clinic queue</h1>
            <p className="mt-2 text-sm leading-6 text-ink-soft">Same-day patients and walk-ins in your clinic.</p>
          </div>
        </div>
      </div>

      {error ? <div role="alert" className="status-error">{error}</div> : null}
      {message ? <div role="status" className="status-success">{message}</div> : null}

      <div className="rounded-xl border border-hairline bg-white" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <label className="block w-full text-xs font-medium text-ink-soft sm:w-56">
            Queue date
            <input
              type="date"
              disabled={Boolean(editingId)}
              value={date}
              onChange={(event) => {
                if (!event.target.value) return;
                selectedDateRef.current = event.target.value;
                requestRef.current += 1;
                setDate(event.target.value);
                setAppointments([]);
                setLoading(true);
                setError("");
                setMessage("");
                setHasLoaded(false);
              }}
              className="aesthetic-input mt-1.5 w-full py-2.5 text-sm"
            />
          </label>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {isPastDate ? <span className="text-sm text-ink-soft">Past queue · View only</span> : null}
            {queueSession ? (
              <div className="flex flex-col gap-1.5 sm:items-end">
                <span className={`w-fit rounded-full border px-3 py-1 text-xs font-semibold uppercase ${queueSession.status === "OPEN" ? "border-success-200 bg-success-50 text-success-800" : "border-hairline bg-canvas-soft text-ink-soft"}`}>{queueSession.status}</span>
                {queueSession.status === "CLOSED" ? <p className="text-xs text-ink-soft">Closed after clinic hours.</p> : null}
              </div>
            ) : null}
            {!isPastDate && !loading && remainingCount > 0 ? (
              <button type="button" disabled={cancelling} onClick={() => { setCancellationError(""); setCancellationReason(""); setCancelDate(date); }} className="rounded-xl border border-danger-200 px-4 py-2.5 text-sm font-semibold text-danger-700 hover:bg-danger-50 disabled:opacity-50">
                Cancel remaining queue
              </button>
            ) : null}
          </div>
        </div>

        {loading ? <p role="status" className="px-6 py-16 text-center text-sm text-ink-soft">Loading queue...</p> : error && !hasLoaded ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-ink">Unable to load the queue</h2>
            <p className="mt-2 text-sm text-ink-soft">Try again to see your patients.</p>
            <button type="button" onClick={loadQueue} className="quiet-action mt-4 px-4 py-2.5 text-sm">Try again</button>
          </div>
        ) : !hasQueueRecords ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-canvas-soft text-ink-soft"><LineIcon name="queue" className="h-7 w-7" /></span>
            <h2 className="mt-5 text-base font-semibold text-ink">No patients in this queue</h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-ink-soft">Same-day patients and walk-ins will appear here after registration.</p>
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {awaitingQueue.map((appointment) => <QueuePatient key={appointment.id} appointment={appointment} readOnly={isPastDate} offline={offline} offlineEligible={false} onEditingChange={onEditingChange} onDiagnosisSaved={loadQueue} onOpenPatient={setPatientAppointment} />)}
            {visibleQueue.map((appointment) => <QueuePatient key={appointment.id} appointment={appointment} readOnly={isPastDate} offline={offline} offlineEligible={offlineTarget?.appointment.id === appointment.id} onEditingChange={onEditingChange} nextQueueId={nextWaiting?.queue.id} onDiagnosisSaved={loadQueue} onOpenPatient={setPatientAppointment} />)}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(cancelDate) && !isPastDate}
        title="Cancel remaining queue?"
        description={`Cancel all remaining by-schedule patients for ${cancelDate ? formatLongDate(cancelDate) : "this date"}? The current consultation, completed visits, and by-appointment bookings will be kept.`}
        confirmLabel="Cancel remaining patients"
        cancelLabel="Keep queue"
        tone="danger"
        busy={cancelling}
        confirmDisabled={!cancellationReason.trim()}
        error={cancellationError}
        onConfirm={cancelRemainingQueue}
        onCancel={() => { if (!cancellingRef.current) setCancelDate(""); }}
      >
        <CancellationReasonField value={cancellationReason} onChange={setCancellationReason} disabled={cancelling} />
      </ConfirmDialog>
      {patientAppointment ? (
        <AppointmentPatientDialog key={patientAppointment.id} appointment={patientAppointment} onClose={() => setPatientAppointment(null)} />
      ) : null}
    </section>
  );
}

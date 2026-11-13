import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FormDialog } from "../common/FormDialog.jsx";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { getApiError } from "../../services/api.js";
import {
  correctStaffPatientNoShow,
  getStaffPatientAttendance,
  liftStaffPatientBookingRestriction,
} from "../../services/staffService.js";
import { formatLongDate } from "../../utils/date.js";
import { formatClinicTime } from "../../utils/weeklySchedule.js";

const manilaDateTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  dateStyle: "long",
  timeStyle: "short",
});

const noShowReasonLabels = {
  ARRIVAL_GRACE_EXPIRED: "Missed appointment check-in",
  QUEUE_ABSENCE_CONFIRMED: "Absence confirmed by the secretary",
};

export function StaffPatientAttendance({ patientId }) {
  const headingId = useId();
  const [review, setReview] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const readRequest = useRef(null);
  const savingRef = useRef(false);

  const loadReview = useCallback(async () => {
    if (savingRef.current) return;
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    try {
      const next = await getStaffPatientAttendance(patientId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setReview(next);
      setLoadError("");
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(getApiError(error));
    }
  }, [patientId]);

  useEffect(() => {
    void loadReview();
    return () => readRequest.current?.abort();
  }, [loadReview]);
  useRealtimeRefresh(loadReview);

  const endsAt = review?.restriction?.endsAt;
  useEffect(() => {
    if (!endsAt) return undefined;
    const remaining = new Date(endsAt).getTime() - Date.now();
    if (remaining <= 0) return undefined;
    const timeout = window.setTimeout(loadReview, remaining + 100);
    return () => window.clearTimeout(timeout);
  }, [endsAt, loadReview]);

  function beginAction(nextAction) {
    setReason("");
    setUpdateError("");
    setAction(nextAction);
  }

  async function submitAction(event) {
    event.preventDefault();
    const note = reason.trim();
    if (!action || note.length < 3 || savingRef.current) return;
    savingRef.current = true;
    readRequest.current?.abort();
    setSaving(true);
    setUpdateError("");
    try {
      const next = action.kind === "correct"
        ? await correctStaffPatientNoShow(patientId, action.id, note)
        : await liftStaffPatientBookingRestriction(patientId, action.id, note);
      setReview(next);
      setLoadError("");
      setNotice(next.restriction ? "No-show corrected." : review.restriction
        ? "Online booking restriction lifted."
        : "No-show corrected.");
      setAction(null);
    } catch (error) {
      setUpdateError(getApiError(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (review && !review.restriction && !review.strikes.length && !notice && !loadError && !action) return null;

  const isCorrection = action?.kind === "correct";
  const actionLabel = isCorrection ? "Correct no-show" : "Lift restriction";

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <h3 id={headingId} className="text-sm font-medium text-ink-soft">Booking attendance</h3>
        {review?.restriction ? (
          <button type="button" disabled={Boolean(loadError)} className="quiet-action px-3 py-1.5 text-sm"
            onClick={() => beginAction({ kind: "lift", id: review.restriction.id })}>
            Lift restriction
          </button>
        ) : null}
      </div>
      {loadError ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-danger-700">{loadError}</p>
          <button type="button" className="quiet-action px-3 py-1.5 text-sm" onClick={loadReview}>Retry</button>
        </div>
      ) : null}
      {!review && !loadError ? <p role="status" className="mt-3 text-sm text-ink-soft">Loading booking attendance…</p> : null}
      {notice ? <p role="status" className="mt-3 text-sm font-medium text-success-800">{notice}</p> : null}
      {review?.restriction ? (
        <p className="mt-3 rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm text-pending-800">
          Online booking is restricted until <strong>{manilaDateTime.format(new Date(endsAt))} Manila time</strong>.
        </p>
      ) : null}
      {review?.strikes.length ? (
        <ul className="divide-y divide-hairline">
          {review.strikes.map(strike => (
            <li key={strike.appointmentId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-ink">
                  {formatLongDate(strike.appointmentDate)}{strike.startTime ? ` · ${formatClinicTime(strike.startTime)}` : ""}
                </p>
                <p className="break-words text-sm text-ink-soft">
                  {strike.doctorName} · {strike.bookingPath === "SCHEDULE" ? "By schedule" : "By appointment"}
                </p>
                <p className="mt-1 text-xs text-ink-soft">
                  {strike.excusedAt ? "Corrected" : noShowReasonLabels[strike.reason] ?? "Confirmed no-show"}
                  {strike.triggeredRestriction && !strike.excusedAt ? " · Counted toward restriction" : ""}
                </p>
                {strike.excusedAt && strike.excuseReason ? <p className="mt-1 break-words text-xs text-ink-soft">{strike.excuseReason}</p> : null}
              </div>
              {!strike.excusedAt ? (
                <button type="button" disabled={Boolean(loadError)} className="quiet-action px-3 py-1.5 text-sm"
                  aria-label={`Correct no-show for ${formatLongDate(strike.appointmentDate)}${strike.startTime ? ` at ${formatClinicTime(strike.startTime)}` : ""}`}
                  onClick={() => beginAction({ kind: "correct", id: strike.appointmentId, visitDate: strike.appointmentDate, startTime: strike.startTime })}>
                  Correct no-show
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <FormDialog
        open={Boolean(action)}
        onClose={() => { if (!savingRef.current) setAction(null); }}
        closeDisabled={saving}
        title={actionLabel}
        description={isCorrection
          ? `Correct the no-show from ${formatLongDate(action.visitDate)}${action.startTime ? ` at ${formatClinicTime(action.startTime)}` : ""}. The correction will be recorded in the audit trail.`
          : "Restore online booking immediately. The reason will be recorded in the audit trail."}
      >
        <form className="space-y-4" onSubmit={submitAction}>
          <label className="block text-sm font-medium text-ink">
            Reason
            <textarea className="aesthetic-input mt-2 w-full p-3" rows={3} required maxLength={500}
              value={reason} disabled={saving} onChange={event => setReason(event.target.value)} />
          </label>
          {updateError ? <p role="alert" className="text-sm text-danger-700">{updateError}</p> : null}
          <div className="flex justify-end">
            <button type="submit" disabled={saving || reason.trim().length < 3} className="primary-action px-4 py-2 text-sm disabled:opacity-60">
              {saving ? "Saving…" : actionLabel}
            </button>
          </div>
        </form>
      </FormDialog>
    </section>
  );
}

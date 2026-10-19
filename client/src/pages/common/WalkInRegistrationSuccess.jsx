import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { NewRegistrationAccountHandoff } from "../../components/patient/NewRegistrationAccountHandoff.jsx";
import { StaffAccountConnection } from "../../components/patient/StaffAccountConnection.jsx";

export function WalkInRegistrationSuccess({
  registration,
  doctorSelectable,
  fixedDoctorName,
  queueLinkTo,
  pendingLinkTo,
  allowPatientConnection,
  onDismiss,
  onHandoffClosed,
}) {
  const navigate = useNavigate();
  const handoffRef = useRef(null);
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const [unconfirmedLeave, setUnconfirmedLeave] = useState(null);
  const pendingAppointment = registration.bookingPath === "APPOINTMENT";

  function finishLeaving(destination) {
    if (destination === "queue") navigate(pendingAppointment ? pendingLinkTo : queueLinkTo);
    else onDismiss();
  }

  async function leave(destination) {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    try {
      const cancelled = await (handoffRef.current?.cancelBeforeLeave() ?? true);
      if (cancelled) finishLeaving(destination);
      else setUnconfirmedLeave(destination);
    } finally {
      leavingRef.current = false;
      setLeaving(false);
    }
  }

  return (
    <div aria-live="polite" className="mt-5 rounded-xl border border-success-200 bg-success-50 p-5">
      <p className="text-sm font-semibold text-success-700">
        {pendingAppointment ? "Appointment request submitted" : "Queue number issued"}
      </p>
      {pendingAppointment ? (
        <p className="mt-2 text-sm text-success-900">Waiting for Secretary approval. A queue number will be issued after check-in.</p>
      ) : (
        <p className="mt-1 text-4xl font-semibold tracking-tight text-success-900">
          {registration.queueNumber}
        </p>
      )}
      <p className="mt-2 text-sm font-semibold leading-6 text-success-900">
        {registration.patientName}
        {doctorSelectable ? null : ` · ${fixedDoctorName}`}
      </p>
      {registration.invitationFeedback ? (
        <p className="mt-3 text-sm text-ink-soft">{registration.invitationFeedback}</p>
      ) : null}
      {allowPatientConnection && registration.patientId && registration.newPatient ? (
        <div className="mt-5 border-t border-success-200 pt-5">
          <h2 className="text-lg font-semibold text-ink">Patient information</h2>
          {registration.registrationHandoff ? (
            <NewRegistrationAccountHandoff
              ref={handoffRef}
              patientId={registration.patientId}
              patientName={registration.patientName}
              handoff={registration.registrationHandoff}
              onClosed={onHandoffClosed}
            />
          ) : (
            <p className="mt-3 text-sm text-ink-soft">
              {registration.handoffClosed
                ? "Account handoff ended. The visit remains available."
                : "A new-record code handoff is unavailable. The visit remains; later account connection requires the older-record ID and account check."}
            </p>
          )}
        </div>
      ) : null}
      {allowPatientConnection && !registration.newPatient && registration.accountConnectionEligible && registration.patientId ? (
        <div className="mt-5 border-t border-success-200 pt-5">
          <h2 className="text-lg font-semibold text-ink">Patient information</h2>
          <StaffAccountConnection
            key={registration.patientId}
            patientId={registration.patientId}
            patientName={registration.patientName}
          />
        </div>
      ) : null}
      {unconfirmedLeave ? (
        <div role="alert" className="mt-4 rounded-lg border border-pending-300 bg-pending-50 p-3 text-sm text-pending-900">
          Cancellation could not be confirmed. An unused code may remain active until its server expiry. Please retry, or continue knowing it may still be usable briefly.
          <button type="button" onClick={() => finishLeaving(unconfirmedLeave)} disabled={leaving} className="quiet-action ml-2 px-3 py-2 text-sm disabled:opacity-60">Continue anyway</button>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {(pendingAppointment ? pendingLinkTo : queueLinkTo) ? <button type="button" onClick={() => leave("queue")} disabled={leaving} className="primary-action px-4 py-2.5 text-sm disabled:opacity-60">{pendingAppointment ? "Open appointments" : "Open the queue"}</button> : null}
        <button type="button" onClick={() => leave("dismiss")} disabled={leaving} className="quiet-action px-4 py-2.5 text-sm disabled:opacity-60">Register another walk-in</button>
      </div>
    </div>
  );
}

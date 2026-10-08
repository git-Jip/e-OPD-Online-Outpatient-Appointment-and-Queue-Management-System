import { Link } from "react-router-dom";

export function WalkInRegistrationSuccess({
  registration,
  doctorSelectable,
  fixedDoctorName,
  queueLinkTo,
  onDismiss,
}) {
  return (
    <div aria-live="polite" className="mt-5 rounded-xl border border-success-200 bg-success-50 p-5">
      <p className="text-sm font-semibold text-success-700">Queue number issued</p>
      <p className="mt-1 text-4xl font-semibold tracking-tight text-success-900">
        {registration.queueNumber}
      </p>
      <p className="mt-2 text-sm font-semibold leading-6 text-success-900">
        {registration.patientName}
        {doctorSelectable ? null : ` · ${fixedDoctorName}`}
      </p>
      {registration.invitationFeedback ? (
        <p className="mt-3 text-sm text-ink-soft">{registration.invitationFeedback}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {queueLinkTo ? (
          <Link to={queueLinkTo} className="primary-action px-4 py-2.5 text-sm">
            Open the queue
          </Link>
        ) : null}
        <button type="button" onClick={onDismiss} className="quiet-action px-4 py-2.5 text-sm">
          Register another walk-in
        </button>
      </div>
    </div>
  );
}

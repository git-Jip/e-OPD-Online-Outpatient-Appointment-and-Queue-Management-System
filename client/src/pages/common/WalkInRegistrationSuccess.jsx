import { useNavigate } from "react-router-dom";

export function WalkInRegistrationSuccess({
  registration,
  doctorSelectable,
  fixedDoctorName,
  queueLinkTo,
  pendingLinkTo,
  onDismiss,
}) {
  const navigate = useNavigate();
  const bookedAppointment = registration.bookingPath === "APPOINTMENT";
  const destination = bookedAppointment ? pendingLinkTo : queueLinkTo;

  if (!registration.invitationRequested) return null;

  return (
    <section className="section-card mt-5" aria-label="Patient account setup">
      <h2 className="text-lg font-semibold text-ink">Patient account setup</h2>
      <p className="mt-2 text-sm font-medium leading-6 text-ink">
        {registration.patientName}
        {doctorSelectable ? null : ` · ${fixedDoctorName}`}
      </p>
      {registration.invitationFeedback ? (
        <p className="mt-3 text-sm leading-6 text-ink-soft">{registration.invitationFeedback}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {destination ? <button type="button" onClick={() => navigate(destination)} className="primary-action px-4 py-2.5 text-sm">{bookedAppointment ? "Open appointments" : "Open the queue"}</button> : null}
        <button type="button" onClick={onDismiss} className="quiet-action px-4 py-2.5 text-sm">Register another walk-in</button>
      </div>
    </section>
  );
}

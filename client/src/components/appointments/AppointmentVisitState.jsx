import { StatusBadge } from "../common/StatusBadge.jsx";
import { APPOINTMENT_CHECK_IN_EARLY_MINUTES, APPOINTMENT_CHECK_IN_GRACE_MINUTES } from "../../utils/appointmentCheckInWindow.js";

function visitStage(appointment, queue = appointment.queue) {
  if (queue?.status === "SERVING" || appointment.status === "IN_CONSULTATION") return "CONSULTATION";
  if (queue?.status === "CALLED") return "CALLED";
  if (queue?.status === "WAITING" || ["CHECKED_IN", "IN_QUEUE"].includes(appointment.status)) return "WAITING";
  return "BOOKED";
}

export function AppointmentVisitStatus({ appointment, queue, size = "md" }) {
  const stage = visitStage(appointment, queue);
  if (stage === "BOOKED") return null;
  if (stage === "CONSULTATION") return <StatusBadge kind="appointment" status="IN_CONSULTATION" label="In consultation" size={size} />;
  return <StatusBadge kind="queue" status={stage === "CALLED" ? "CALLED" : "WAITING"} label={stage === "CALLED" ? "Your turn" : "Waiting"} size={size} />;
}

export function AppointmentVisitGuidance({ appointment, queue, className = "" }) {
  const stage = visitStage(appointment, queue);
  const roomNumber = appointment.doctor.roomNumber;
  const heading = {
    BOOKED: "Before your visit",
    WAITING: "Waiting for consultation",
    CALLED: "The doctor is ready",
    CONSULTATION: "Consultation in progress",
  }[stage];
  const message = {
    BOOKED: `Visit the OPD from ${APPOINTMENT_CHECK_IN_EARLY_MINUTES} minutes before until ${APPOINTMENT_CHECK_IN_GRACE_MINUTES} minutes after your appointment time. Let the staff know you're here.`,
    WAITING: "Please wait for the doctor to call you.",
    CALLED: roomNumber ? `Please proceed to Room ${roomNumber}.` : "Please speak with the clinic staff for directions.",
    CONSULTATION: "Your consultation is in progress.",
  }[stage];

  return (
    <div role={stage === "CALLED" ? "status" : undefined} className={`min-w-0 ${className}`}>
      <p className="text-sm font-semibold text-ink">{heading}</p>
      <p className="mt-1 break-words text-sm leading-6 text-ink-soft">{message}</p>
      {["BOOKED", "WAITING"].includes(stage) ? (
        <p className="mt-2 text-xs leading-5 text-ink-soft">Your consultation may start later if earlier visits take longer.</p>
      ) : null}
    </div>
  );
}

export function AppointmentVisitProgress({ appointment, queue }) {
  const steps = ["Booked", "Waiting", "Consultation"];
  const stage = visitStage(appointment, queue);
  const progress = stage === "CONSULTATION" ? 2 : stage === "BOOKED" ? 0 : 1;

  return (
    <div className="mt-6 border-t border-hairline pt-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-ink-soft">Visit progress</p>
        <p className="text-xs font-semibold text-ink-soft">Step {progress + 1} of {steps.length}</p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5" role="list" aria-label="Appointment progress">
        {steps.map((step, index) => (
          <div key={step} role="listitem" aria-current={index === progress ? "step" : undefined}>
            <span className={`block h-1.5 rounded-full ${index <= progress ? "bg-brand-600" : "bg-hairline"}`} />
            <span className={`mt-2 block text-xs font-semibold ${index === progress ? "text-brand-800" : index < progress ? "text-ink" : "text-ink-soft"}`}>{step}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

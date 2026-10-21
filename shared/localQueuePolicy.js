// LAN policies use signed preparation actors; browser-supplied roles never grant access.
export { QUEUE_LANES, orderQueueBoard, queueLaneOf } from "./queueOrder.js";

const permissions = { DOCTOR: "DOCTOR_MODULE_ACCESS", DOCTOR_SECRETARY: "DOCTOR_MODULE_ACCESS", OPD_STAFF: "OPD_OPERATIONS_ACCESS" };
const actions = {
  queue_read: ["DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"],
  arrival: ["DOCTOR_SECRETARY", "OPD_STAFF"], walk_in: ["DOCTOR_SECRETARY", "OPD_STAFF"],
  queue_status: ["DOCTOR_SECRETARY"], session_status: ["DOCTOR_SECRETARY"], priority: ["DOCTOR_SECRETARY"],
  diagnosis: ["DOCTOR"], completion: ["DOCTOR_SECRETARY"], registration_draft: ["OPD_STAFF"],
  billing: ["DOCTOR_SECRETARY"], cash: ["DOCTOR_SECRETARY"],
};
const transitions = {
  WAITING: ["CALLED", "SKIPPED", "CANCELLED"], CALLED: ["SERVING", "SKIPPED", "CANCELLED"],
  SERVING: ["CANCELLED", "COMPLETED"], SKIPPED: ["CALLED", "CANCELLED"],
};
const categories = ["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"];
const hospitalClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
function conflict(message) {
  throw Object.assign(new Error(message), { code: "LAN_QUEUE_CONFLICT", statusCode: 409, status: 409 });
}

export function assertLocalQueueAction(actor, action) {
  if (!actor || !Object.hasOwn(permissions, actor.roleCode) || actor.permission !== permissions[actor.roleCode] ||
      !Object.hasOwn(actions, action) || !actions[action].includes(actor.roleCode)) {
    throw Object.assign(new Error("This prepared account cannot perform this local queue action."),
      { code: "LAN_QUEUE_FORBIDDEN", statusCode: 403, status: 403 });
  }
}

export function assertLocalQueueTransition({ from, to, sessionStatus, otherActive = false, diagnosisCommitted = false }) {
  if (to === "COMPLETED" && !diagnosisCommitted) conflict("A committed diagnosis is required before completion.");
  if (!["OPEN", "PAUSED"].includes(sessionStatus)) conflict("A closed or unavailable queue session cannot be changed.");
  if (to === "CALLED" && sessionStatus !== "OPEN") conflict("Resume the queue session before calling a patient.");
  if (!Object.hasOwn(transitions, from) || !transitions[from].includes(to)) conflict(`Queue status cannot change from ${from} to ${to}.`);
  if (["CALLED", "SERVING"].includes(to) && otherActive) conflict("Finish the active patient before calling another patient.");
}

export function assertLocalArrival(appointment, now) {
  if (!appointment || !["CONFIRMED", "CHECKED_IN"].includes(appointment.status)) conflict("Only confirmed appointments can be checked in.");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) conflict("A trusted clinic time is required for check-in.");
  const parts = Object.fromEntries(hospitalClock.formatToParts(now).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const appointmentDate = appointment.appointmentDate instanceof Date && Number.isFinite(appointment.appointmentDate.getTime())
    ? appointment.appointmentDate.toISOString().slice(0, 10) : appointment.appointmentDate;
  if (appointmentDate !== date) conflict("Only today's appointments can be checked in.");
  if (!["APPOINTMENT", "SCHEDULE"].includes(appointment.bookingPath)) conflict("The prepared appointment booking path is unavailable.");
  if (appointment.bookingPath === "SCHEDULE" || appointment.status === "CHECKED_IN") return;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(appointment.startTime)) conflict("The prepared appointment time is unavailable.");
  const [hour, minute] = appointment.startTime.split(":").map(Number);
  const current = Number(parts.hour) * 60 + Number(parts.minute), starts = hour * 60 + minute;
  if (current < starts - 30) conflict("Check-in opens 30 minutes before the appointment.");
  if (current > starts + 15) conflict("The 15-minute check-in grace period has ended. Register the patient as a walk-in.");
}

export function assertLocalPriority({ queueStatus, priorStatus, category, decision }) {
  if (!["WAITING", "CALLED"].includes(queueStatus)) conflict("Priority can only be requested or reviewed for a waiting or called patient.");
  if (!categories.includes(category)) conflict("Choose a supported priority category.");
  if (decision === undefined) {
    if (priorStatus != null) conflict("This queue entry already has a priority request.");
  } else if (!["APPROVED", "REJECTED"].includes(decision) || priorStatus !== "PENDING") {
    conflict("Only a pending priority request can be approved or rejected.");
  }
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { offlineDoctorCompletionTarget } from "../shared/queueOrder.js";
import { commandKind } from "../client/src/services/pwaOffline/policy.js";
import { hospitalClock, ingestResponse, projectCommand } from "../client/src/services/pwaOffline/projections.js";

function clinic() {
  const day = hospitalClock().date;
  const doctor = { id: "doctor" };
  const session = { id: "session", doctorId: doctor.id, queueDate: day, status: "OPEN",
    currentlyServingNumber: null, regularCallsSincePriority: 1, scheduleQueueOrder: ["queue-first", "queue-priority"] };
  const visits = [["first", 1, "08:00", "SCHEDULE"], ["priority", 3, "08:30", "SCHEDULE"], ["booked", 2, "09:00", "APPOINTMENT"]]
    .map(([id, number, startTime, bookingPath]) => ({ id, startTime, bookingPath, doctor,
      appointmentDate: day, status: "IN_QUEUE", diagnosis: id === "booked" ? "Existing diagnosis" : null,
      patient: { id: `patient-${id}`, name: id },
      queue: { id: `queue-${id}`, queueNumber: number, status: "WAITING", session,
        priority: id === "priority" ? { status: "APPROVED" } : null } }));
  const account = { user: { role: "DOCTOR" }, grant: { doctorId: doctor.id }, responses: [] };
  ingestResponse(account, { url: "/doctor/appointments" }, { appointments: visits });
  return account;
}
const config = (id, data = {}) => ({ method: "post", url: `/doctor/appointments/${id}/offline-completion`, data });
const complete = (account, id, data) => projectCommand(account, config(id, data), "offlineCompletion",
  { localIds: {}, createdAt: new Date().toISOString() });
function target(account) {
  return offlineDoctorCompletionTarget(Object.values(account.entities.appointments)
    .map(visit => ({ ...visit.queue, appointment: visit, priorityRequest: visit.queue.priority })), account.entities.sessions.session);
}

test("only doctors can journal the offline completion command", () => {
  assert.equal(commandKind(config("first"), { role: "DOCTOR" }), "offlineCompletion");
  for (const role of ["DOCTOR_SECRETARY", "OPD_STAFF", "PATIENT", "ADMIN"]) {
    assert.equal(commandKind(config("first"), { role }), null);
  }
});

test("offline completion follows both lanes, saves diagnosis and preserves it on Finish", () => {
  const account = clinic();
  assert.equal(target(account).appointment.id, "first");
  complete(account, "first", { diagnosis: "  Viral respiratory infection  " });
  const first = account.entities.appointments.first;
  assert.equal(first.diagnosis, "Viral respiratory infection");
  assert.equal(first.status, "COMPLETED");
  assert.equal(first.queue.status, "COMPLETED");
  assert.ok(first.queue.serviceStartedAt);
  assert.equal(account.entities.sessions.session.currentlyServingNumber, null);
  assert.equal(account.entities.sessions.session.regularCallsSincePriority, 2);
  assert.equal(target(account).appointment.id, "priority");
  complete(account, "priority");
  assert.equal(account.entities.appointments.priority.diagnosis, null);
  assert.equal(account.entities.sessions.session.regularCallsSincePriority, 0);
  assert.equal(target(account).appointment.id, "booked");
  complete(account, "booked");
  assert.equal(account.entities.appointments.booked.diagnosis, "Existing diagnosis");
  assert.equal(account.entities.sessions.session.regularCallsSincePriority, 0);
  assert.equal(target(account), null);
});

test("invalid or out-of-order completions leave all saved records unchanged", () => {
  const cases = [
    account => { account.user.role = "DOCTOR_SECRETARY"; },
    account => { account.grant.doctorId = "other-doctor"; },
    account => { account.entities.sessions.session.status = "PAUSED"; },
    account => { account.entities.sessions.session.status = "CLOSED"; },
    account => { account.entities.sessions.session.status = undefined; },
    account => { account.entities.sessions.session.doctorId = "other-doctor"; },
    account => { account.entities.sessions.session.queueDate = "2000-01-01"; },
    account => { account.entities.sessions.session.queueDate = "2100-01-01"; },
    account => { account.entities.appointments.first.appointmentDate = "2000-01-01"; },
    account => { account.entities.appointments.first.appointmentDate = "2100-01-01"; },
    account => { account.entities.appointments.first.status = "CANCELLED"; },
    account => { account.entities.appointments.priority.queue.status = "CALLED"; },
  ];
  for (const prepare of cases) {
    const account = clinic(); prepare(account);
    const before = JSON.stringify(account.entities);
    assert.throws(() => complete(account, "first"));
    assert.equal(JSON.stringify(account.entities), before);
  }
  for (const [id, body] of [["priority", {}], ["booked", {}], ["first", { diagnosis: "ab" }], ["first", { diagnosis: "x".repeat(1001) }]]) {
    const account = clinic();
    const before = JSON.stringify(account.entities);
    assert.throws(() => complete(account, id, body));
    assert.equal(JSON.stringify(account.entities), before);
  }
});

test("called or serving consultations precede waiting patients without double-counting priority turns", () => {
  for (const status of ["CALLED", "SERVING"]) {
    const account = clinic();
    const visit = account.entities.appointments.booked;
    visit.queue.status = status;
    visit.status = status === "SERVING" ? "IN_CONSULTATION" : "CHECKED_IN";
    if (status === "SERVING") account.entities.sessions.session.status = "PAUSED";
    assert.equal(target(account).appointment.id, "booked");
    complete(account, "booked");
    assert.equal(visit.status, "COMPLETED");
    assert.equal(account.entities.sessions.session.regularCallsSincePriority, 1);
  }
});

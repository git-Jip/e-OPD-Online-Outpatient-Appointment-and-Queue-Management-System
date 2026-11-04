import assert from "node:assert/strict";
import { test } from "node:test";
import { commandKind } from "../client/src/services/pwaOffline/policy.js";
import { hospitalClock, ingestResponse, localRead, projectCommand } from "../client/src/services/pwaOffline/projections.js";

const doctor = { id: "doctor", name: "Fictional doctor" };
const patient = { id: "patient", name: "Fictional patient" };
const completedAt = new Date().toISOString();
const finishConfig = { method: "patch", url: "/doctor/queues/queue/status", data: { status: "COMPLETED" } };

function savedVisit({ bookingPath = "SCHEDULE", sessionStatus = "OPEN", diagnosis = "Recorded by the doctor", ...overrides } = {}) {
  const account = { user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id }, doctors: [doctor], responses: [] };
  const appointment = { id: "visit", appointmentDate: hospitalClock().date, bookingPath, doctor, patient, status: "IN_CONSULTATION", diagnosis,
    queue: { id: "queue", queueNumber: 7, status: "SERVING", lane: bookingPath,
      session: { id: "session", doctorId: doctor.id, queueDate: hospitalClock().date, status: sessionStatus, currentlyServingNumber: 7 } }, ...overrides };
  ingestResponse(account, { url: "/doctor/appointments" }, { appointments: [appointment] });
  return account;
}

const finish = (account, config = finishConfig) => projectCommand(account, config, "queue", { localIds: {}, createdAt: completedAt });

test("offline Secretary Finish is allowed without granting diagnosis or OPD staff actions", () => {
  assert.equal(commandKind(finishConfig, { role: "DOCTOR_SECRETARY" }), "queue");
  for (const role of ["OPD_STAFF", "DOCTOR", "PATIENT"]) assert.equal(commandKind(finishConfig, { role }), null);
  assert.equal(commandKind({ method: "patch", url: "/doctor/appointments/visit/diagnosis", data: { diagnosis: "Changed" } }, { role: "DOCTOR_SECRETARY" }), null);
});

test("offline Secretary Finish completes serving visits and exposes billing while preserving the doctor's diagnosis", () => {
  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    for (const sessionStatus of ["OPEN", "PAUSED"]) {
      for (const diagnosis of [null, "Recorded by the doctor"]) {
        const account = savedVisit({ bookingPath, sessionStatus, diagnosis });
        // A status action cannot change clinical text, even if a caller includes it.
        const result = finish(account, { ...finishConfig, data: { status: "COMPLETED", diagnosis: "Replacement" } });
        const appointment = account.entities.appointments.visit;
        assert.equal(appointment.status, "COMPLETED");
        assert.equal(appointment.diagnosis, diagnosis);
        assert.equal(appointment.completedAt, completedAt);
        assert.equal(appointment.queue.status, "COMPLETED");
        assert.equal(appointment.queue.completedAt, completedAt);
        assert.equal(account.entities.sessions.session.currentlyServingNumber, null);
        assert.deepEqual(result.changed.sort(), ["appointment:visit", "queue:queue", "queueSession:session"]);
        const billing = localRead(account, { url: "/doctor/payments" });
        assert.deepEqual(billing.unbilledAppointments.map(visit => visit.id), ["visit"]);
        assert.deepEqual(billing.payments, []);
      }
    }
  }
});

test("offline Secretary Finish rejects unstarted, foreign, closed, and historical visits without changes", () => {
  const cases = [
    account => { account.entities.appointments.visit.queue.status = "WAITING"; },
    account => { account.entities.appointments.visit.queue.status = "CALLED"; },
    account => { account.entities.appointments.visit.status = "IN_QUEUE"; },
    account => { account.entities.appointments.visit.doctor.id = "other-doctor"; },
    account => { account.entities.sessions.session.status = "CLOSED"; },
    account => { account.entities.sessions.session.queueDate = "2000-01-01"; },
    account => { account.entities.sessions.session.queueDate = "2100-01-01"; },
    account => { account.entities.appointments.visit.appointmentDate = "2000-01-01"; },
    account => { account.entities.appointments.visit.appointmentDate = "2100-01-01"; },
    account => { account.user.role = "OPD_STAFF"; },
  ];
  for (const prepare of cases) {
    const account = savedVisit();
    prepare(account);
    const before = JSON.stringify(account.entities);
    assert.throws(() => finish(account));
    assert.equal(JSON.stringify(account.entities), before);
  }
});

test("offline Secretary Finish reveals an existing bill without duplicating it", () => {
  const account = savedVisit();
  ingestResponse(account, { url: "/doctor/payments" }, { payments: [{ id: "payment", status: "UNPAID", amountDue: 250,
    appointment: { ...account.entities.appointments.visit } }] });
  assert.deepEqual(localRead(account, { url: "/doctor/payments" }).payments, []);
  finish(account);
  const billing = localRead(account, { url: "/doctor/payments" });
  assert.deepEqual(billing.payments.map(payment => payment.id), ["payment"]);
  assert.equal(billing.payments[0].appointment.status, "COMPLETED");
  assert.equal(billing.payments[0].amountDue, 250);
  assert.deepEqual(billing.unbilledAppointments, []);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { withUnbilledConsultations } from "../client/src/utils/payments.js";
import { hospitalClock, ingestResponse, localRead, projectCommand } from "../client/src/services/pwaOffline/projections.js";

const doctor = { id: "doctor", name: "Fictional doctor" };
const visit = { id: "visit", status: "COMPLETED", appointmentDate: hospitalClock().date, bookingPath: "SCHEDULE", doctor,
  patient: { id: "patient", name: "Fictional patient" } };
const savedAccount = () => ({ user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id }, doctors: [doctor], responses: [] });

test("unbilled completed visits have an unset fee and use existing bills without duplicate rows", () => {
  const rows = withUnbilledConsultations([], [visit, { ...visit, id: "active", status: "IN_CONSULTATION" }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].needsBilling, true);
  assert.equal(rows[0].amountDue, null);
  assert.equal(rows[0].isPosted, false);
  const posted = { id: "payment", appointment: visit, amountDue: 250, status: "VERIFIED" };
  assert.deepEqual(withUnbilledConsultations([posted], [visit]), [posted]);
});

test("offline diagnosis completion appears in secretary billing without fabricating a payment", () => {
  const saved = savedAccount();
  ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [{ ...visit, status: "IN_CONSULTATION",
    queue: { id: "queue", queueNumber: 1, status: "SERVING", session: { id: "session", currentlyServingNumber: 1 } } }, { ...visit, id: "foreign", doctor: { id: "other" } }] });
  projectCommand(saved, { url: "/doctor/appointments/visit/diagnosis", data: { diagnosis: "Routine follow-up", finishConsultation: true } },
    "diagnosis", { localIds: {}, createdAt: new Date().toISOString() });
  const read = params => localRead(saved, { url: "/doctor/payments", params });
  assert.deepEqual(read({}).unbilledAppointments.map(a => a.id), [visit.id]);
  assert.deepEqual(read({}).payments, []);
  for (const params of [{ type: "MEDICAL_REQUEST" }, { type: "APPOINTMENT" }, { status: "VERIFIED" }, { view: "HISTORY" }, { date: "2020-01-01" }, { channel: "ONLINE" }]) {
    assert.deepEqual(read(params).unbilledAppointments, []);
  }
  ingestResponse(saved, { url: "/doctor/payments" }, { payments: [{ id: "payment", appointment: visit, status: "UNPAID" }] });
  assert.deepEqual(read({}).unbilledAppointments, []);
});

test("offline doctor Finish completes the serving visit and preserves its diagnosis field", () => {
  for (const diagnosis of [null, "Previously saved diagnosis"]) {
    const saved = { ...savedAccount(), user: { role: "DOCTOR" } };
    ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [{ ...visit, diagnosis, status: "IN_CONSULTATION",
      queue: { id: "queue", queueNumber: 1, status: "SERVING", session: { id: "session", currentlyServingNumber: 1 } } }] });
    const action = { localIds: {}, createdAt: new Date().toISOString() };
    const config = { url: "/doctor/appointments/visit/diagnosis", data: { finishConsultation: true } };
    const appointment = saved.entities.appointments.visit;
    appointment.queue.status = "CALLED";
    assert.throws(() => projectCommand(saved, config, "diagnosis", action), /currently in progress/);
    appointment.queue.status = "SERVING";
    projectCommand(saved, config, "diagnosis", action);
    assert.equal(appointment.status, "COMPLETED");
    assert.equal(appointment.diagnosis, diagnosis);
    assert.equal(appointment.completedAt, action.createdAt);
    assert.equal(appointment.queue.status, "COMPLETED");
    assert.equal(appointment.queue.completedAt, action.createdAt);
    assert.equal(saved.entities.sessions.session.currentlyServingNumber, null);
  }
});

test("pending billing payloads remain available in the saved secretary snapshot", () => {
  const saved = savedAccount();
  ingestResponse(saved, { url: "/doctor/payments" }, { payments: [], unbilledAppointments: [visit] });
  assert.equal(localRead(saved, { url: "/doctor/payments" }).unbilledAppointments[0].id, visit.id);
});

test("saved consultation bills stay hidden until completion without hiding document charges", () => {
  const unfinished = ["PENDING", "CONFIRMED", "IN_QUEUE", "IN_CONSULTATION", "CANCELLED", "NO_SHOW"]
    .flatMap(status => ["APPOINTMENT", "SCHEDULE"].map(bookingPath => ({
      id: `${bookingPath}-${status}`, appointment: { ...visit, id: `${bookingPath}-${status}`, bookingPath, status }, status: "UNPAID",
    })));
  const completed = ["APPOINTMENT", "SCHEDULE"].map(bookingPath => ({
    id: `completed-${bookingPath}`, appointment: { ...visit, id: `completed-${bookingPath}`, bookingPath }, status: "UNPAID",
  }));
  const document = { id: "document", appointment: null, status: "UNPAID",
    medicalRequest: { id: "request", patient: visit.patient, doctor, appointment: unfinished[0].appointment } };
  assert.deepEqual(withUnbilledConsultations([...unfinished, ...completed, document]), [...completed, document]);
});

test("offline saved bills use the latest consultation status and become visible after completion", () => {
  const saved = savedAccount();
  const payment = { id: "payment", appointment: visit, status: "UNPAID", amountDue: 250 };
  const document = { id: "document", appointment: null, status: "UNPAID",
    medicalRequest: { id: "request", patient: visit.patient, doctor, appointment: { ...visit, status: "CONFIRMED" } } };
  ingestResponse(saved, { url: "/doctor/payments" }, { payments: [payment, document] });
  ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [{ ...visit, status: "IN_CONSULTATION",
    queue: { id: "queue", queueNumber: 1, status: "SERVING", session: { id: "session", currentlyServingNumber: 1 } } }] });
  const read = () => localRead(saved, { url: "/doctor/payments" });
  assert.deepEqual(read().payments.map(row => row.id), [document.id]);
  assert.deepEqual(read().unbilledAppointments, []);
  // Hiding a premature bill must not delete or rewrite the saved financial record.
  assert.equal(saved.entities.payments[payment.id].amountDue, 250);
  projectCommand(saved, { url: "/doctor/appointments/visit/diagnosis", data: { diagnosis: "Routine follow-up", finishConsultation: true } },
    "diagnosis", { localIds: {}, createdAt: new Date().toISOString() });
  const visible = withUnbilledConsultations(read().payments, read().unbilledAppointments);
  assert.equal(visible.length, 2);
  assert.equal(visible.find(row => row.id === payment.id)?.appointment.status, "COMPLETED");
  assert.deepEqual(read().unbilledAppointments, []);
});

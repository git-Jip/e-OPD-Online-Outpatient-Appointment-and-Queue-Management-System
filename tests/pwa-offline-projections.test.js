import assert from "node:assert/strict";
import { test } from "node:test";
import { getQueueSessionUpdate, canCacheRequest, commandKind } from "../client/src/services/pwaOffline/policy.js";
import { hospitalClock, ingestResponse, ingestSessions, localRead, projectCommand, reconcilePwaReceipt } from "../client/src/services/pwaOffline/projections.js";

const patient = { id: "patient", name: "Fictional patient" };
const doctor = { id: "doctor", name: "Fictional doctor" };
const visit = { id: "visit", patient, doctor, appointmentDate: "2026-11-03", startTime: "08:00", status: "CONFIRMED", bookingPath: "APPOINTMENT" };
const account = () => ({ user: { role: "OPD_STAFF" }, grant: {}, doctors: [doctor], responses: [], mappings: {}, outbox: [] });

test("saved staff visit dates follow the view and filters without selected-date or page limits", () => {
  const saved = account();
  const url = "/staff/visit-monitor/dates";
  assert.equal(canCacheRequest({ url }, saved.user), true);
  assert.equal(canCacheRequest({ url }, { role: "PATIENT" }), false);
  ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [
    { ...visit, id: "one", source: "ONLINE", appointmentDate: "2026-11-04" },
    { ...visit, id: "two", source: "WALK_IN", appointmentDate: "2026-11-05" },
    { ...visit, id: "schedule", source: "WALK_IN", bookingPath: "SCHEDULE", appointmentDate: "2026-11-06" },
    { ...visit, id: "history", source: "WALK_IN", status: "COMPLETED", appointmentDate: "2026-11-07" },
  ] });
  const dates = params => localRead(saved, { url, params }).dates;
  assert.deepEqual(dates({ view: "APPOINTMENTS", date: "2026-11-04", limit: 1 }), ["2026-11-04", "2026-11-05"]);
  assert.deepEqual(dates({ view: "APPOINTMENTS", source: "WALK_IN" }), ["2026-11-05"]);
  assert.deepEqual(dates({ view: "APPOINTMENTS", patient: "missing" }), []);
  assert.deepEqual(dates({ view: "APPOINTMENTS", doctorId: "other" }), []);
  assert.deepEqual(dates({ view: "HISTORY" }), ["2026-11-07"]);
  assert.deepEqual(dates({ view: "HISTORY", bookingPath: "SCHEDULE" }), []);
  const rows = localRead(saved, { url: "/staff/appointments", params: { view: "ACTIVE", bookingPath: "APPOINTMENT", source: "WALK_IN", patient: patient.name } }).appointments;
  assert.deepEqual(rows.map(a => a.id), ["two"]);
  assert.deepEqual(localRead(saved, { url: "/staff/appointments", params: { view: "HISTORY" } }).appointments.map(a => a.id), ["history"]);
});

test("saved clinic calendar dates exclude empty queues and completed rows while including the serving booked visit", () => {
  const saved = account();
  const entry = (id, bookingPath, status, name) => ({ id, status, queueNumber: 1, patient: { id, name }, appointment: { ...visit, id: `visit-${id}`, bookingPath } });
  ingestResponse(saved, { url: "/staff/visit-monitor/queues" }, { sessions: [
    { id: "current", doctor, queueDate: "2026-11-04", entries: [entry("waiting", "SCHEDULE", "WAITING", "Waiting patient")], currentPatient: entry("serving", "APPOINTMENT", "SERVING", "Serving patient") },
    { id: "completed", doctor, queueDate: "2026-11-05", entries: [entry("done", "SCHEDULE", "COMPLETED", "Finished patient")] },
    { id: "empty", doctor, queueDate: "2026-11-06", entries: [] },
  ] });
  const dates = patient => localRead(saved, { url: "/staff/visit-monitor/dates", params: { view: "QUEUE", patient } }).dates;
  assert.deepEqual(dates(), ["2026-11-04"]);
  assert.deepEqual(dates("Serving"), ["2026-11-04"]);
  assert.deepEqual(dates("Finished"), []);
});

test("offline patient totals use the exact saved aggregate instead of a bounded patient list", () => {
  for (const [url, params] of [["/staff/patients", { summary: "true" }], ["/doctor/patients", { records: "COMPLETED", summary: "true" }]]) {
    const saved = account();
    saved.responses.push({ url, params, data: { totalPatients: 407 } });
    ingestResponse(saved, { url }, { patients: [{ id: "only-saved-patient", name: "Fictional patient" }] });
    assert.deepEqual(localRead(saved, { url, params }), { totalPatients: 407, offlineSnapshot: true });
    assert.throws(() => localRead(saved, { url, params: { ...params, search: "different scope" } }), /not been saved/);
    saved.responses = [];
    assert.throws(() => localRead(saved, { url, params }), /not been saved/);
  }
});

test("profile pictures use their protected cached response and photo edits require a connection", () => {
  const saved = { ...account(), user: { role: "DOCTOR" }, grant: { doctorId: doctor.id } };
  const config = { url: "/doctors/doctor/picture", params: { revision: 1 } };
  assert.equal(canCacheRequest(config, saved.user), true);
  assert.equal(canCacheRequest(config, { role: "PATIENT" }), false);
  assert.equal(localRead(saved, config), null, "The photo route must reach the encrypted response cache instead of returning availability.");
  for (const method of ["put", "delete"]) {
    assert.equal(commandKind({ method, url: "/doctor/profile/picture", data: {} }, saved.user), null);
  }
});

test("offline visit cancellation rejects blank reasons and records the trimmed reason", () => {
  const appointmentDate = hospitalClock().date;
  for (const kind of ["cancel", "queue"]) {
    const saved = { ...account(), user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
    const config = { url: kind === "cancel" ? "/doctor/appointments/visit/cancel" : "/doctor/queues/queue/status" };
    const session = { id: "session", doctorId: doctor.id, queueDate: appointmentDate, status: "OPEN" };
    const queue = { id: "queue", queueNumber: 1, status: "WAITING", session };
    ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [{ ...visit, appointmentDate, status: "IN_QUEUE", queue }] });
    const cancel = reason => projectCommand(saved, { ...config, data: { status: "CANCELLED", reason } }, kind,
      { createdAt: new Date().toISOString(), localIds: {} });
    assert.throws(() => cancel("   "), /cancellation reason/iu);
    assert.equal(saved.entities.appointments.visit.status, "IN_QUEUE");
    assert.equal(saved.entities.appointments.visit.queue.status, "WAITING");
    cancel("  Clinic staffing changed.  ");
    assert.equal(saved.entities.appointments.visit.status, "CANCELLED");
    assert.equal(saved.entities.appointments.visit.cancellationReason, "Clinic staffing changed.");
  }
});

test("offline doctor names use MD while patient and other personnel names stay unchanged", () => {
  const saved = account();
  saved.doctors = [{ id: "doctor", firstName: "Ana", middleName: "Mae", lastName: "Reyes", suffix: "Jr." }];
  assert.equal(localRead(saved, { url: "/staff/doctors" }).doctors[0].name, "Ana Mae Reyes Jr., MD");
  ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [visit] });
  const result = localRead(saved, { url: "/staff/appointments" }).appointments[0];
  assert.equal(result.doctor.name, "Fictional doctor, MD");
  assert.equal(result.patient.name, "Fictional patient");
  saved.user = { role: "DOCTOR", displayName: "Dr. Ana Mae Reyes Jr., MD" };
  assert.equal(localRead(saved, { url: "/auth/me" }).user.displayName, "Ana Mae Reyes Jr., MD");
  saved.user = { role: "DOCTOR_SECRETARY", displayName: "Test Secretary" };
  assert.equal(localRead(saved, { url: "/auth/me" }).user.displayName, "Test Secretary");
});

test("offline patient searches match identity fields rather than unrelated record details", () => {
  const saved = account();
  const matching = { id: "matching", firstName: "Jefferson", middleName: "Saballo", lastName: "Lagan", contactNumber: "09924929359", user: { email: "jefferson@example.test" } };
  const unrelated = { id: "unrelated", name: "Ana Cruz", contactNumber: "09123456789", addressLine: "Jefferson Street", previousHospitalDoctor: "Jefferson Lagan", visitHistory: [{ diagnosis: "Referred by Jefferson" }] };
  ingestResponse(saved, { url: "/doctor/patients" }, { patients: [matching, unrelated] });
  const search = (url, term) => localRead(saved, { url, params: { search: term } }).patients.map(row => row.id);
  for (const url of ["/doctor/walk-in-patients", "/doctor/patients", "/staff/patients"]) {
    assert.deepEqual(search(url, "jefferson"), ["matching"]);
    assert.deepEqual(search(url, "  LAGAN   Jefferson  "), ["matching"]);
    assert.deepEqual(search(url, "+639924929359"), ["matching"]);
    assert.deepEqual(search(url, "no matching patient"), []);
    assert.deepEqual(search(url, "name"), []);
  }
  assert.deepEqual(search("/doctor/walk-in-patients", "jefferson@example.test"), []);
  assert.deepEqual(search("/staff/patients", "jefferson@example.test"), ["matching"]);
});

test("offline staff dashboard totals cover all matching visits despite a one-row page", () => {
  const saved = account();
  ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [visit, { ...visit, id: "completed", status: "COMPLETED" }, { ...visit, id: "future", appointmentDate: "2026-11-04" }] });
  const result = localRead(saved, { url: "/staff/appointments", params: { date: "2026-11-03", summary: "true", limit: 1 } });
  assert.equal(result.appointments.length, 1);
  assert.deepEqual(result.summary.counts, { CONFIRMED: 1, COMPLETED: 1 });
  assert.deepEqual(result.summary.worklist.map(a => a.id), ["visit"]);
});

test("report previews and downloads require a connection and cannot be cached or queued", () => {
  const user = account().user;
  assert.equal(canCacheRequest({ url: "/staff/reports" }, user), false);
  for (const url of ["/staff/reports", "/staff/reports/export"]) {
    assert.equal(commandKind({ method: "post", url, data: { type: "PAYMENTS" } }, user), null);
  }
});

test("repeated queue refreshes keep a bounded snapshot and preserve the current board", () => {
  const saved = account();
  const queue = { id: "queue", queueNumber: 17, status: "WAITING", patient, appointment: { ...visit, status: "IN_QUEUE", bookingPath: "SCHEDULE" } };
  const session = { id: "session", doctor, doctorId: doctor.id, queueDate: visit.appointmentDate, status: "OPEN", entries: [queue], currentPatient: null };
  const config = { url: "/staff/visit-monitor/queues", params: { date: visit.appointmentDate } };
  ingestResponse(saved, config, { sessions: [session] });
  ingestResponse(saved, config, localRead(saved, config));
  const size = JSON.stringify(saved.entities).length;
  for (let i = 0; i < 30; i++) ingestResponse(saved, config, localRead(saved, config));
  assert.equal(JSON.stringify(saved.entities).length, size);
  assert.equal(saved.entities.sessions.session.entries, undefined);
  assert.equal(saved.entities.appointments.visit.queue.session.queues, undefined);
  assert.equal(localRead(saved, config).sessions[0].entries[0].queueNumber, 17);
});

test("fresh appointment responses update the offline session while retaining queue ordering metadata", () => {
  const saved = { ...account(), user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
  const config = { url: "/doctor/appointments", params: { date: visit.appointmentDate } };
  const session = { id: "session", doctorId: doctor.id, queueDate: visit.appointmentDate, status: "OPEN", currentlyServingNumber: null };
  ingestSessions(saved, [{ ...session, lastIssuedNumber: 8, scheduleQueueOrder: ["queue"] }]);
  const queue = { id: "queue", queueNumber: 8, status: "WAITING", session: { id: session.id, status: "PAUSED" } };
  ingestResponse(saved, config, { appointments: [{ ...visit, queue }] });
  let result = localRead(saved, config);
  assert.deepEqual(result.queueSession, { ...session, priorityInterval: 3, status: "PAUSED" });
  assert.equal(result.appointments[0].queue.session.status, "PAUSED");
  assert.equal(result.appointments[0].queue.session.lastIssuedNumber, 8);
  assert.deepEqual(result.appointments[0].queue.session.scheduleQueueOrder, ["queue"]);

  ingestResponse(saved, config, { appointments: [{ ...visit, queue }], queueSession: session });
  result = localRead(saved, config);
  assert.deepEqual(result.queueSession, { ...session, priorityInterval: 3 });
  assert.equal(result.appointments[0].queue.session.status, "OPEN");
});

test("the offline session uses the selected date and assigned doctor even without queue rows", () => {
  const saved = { ...account(), user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
  const config = { url: "/doctor/appointments", params: { date: visit.appointmentDate } };
  const session = { id: "session", doctorId: doctor.id, queueDate: visit.appointmentDate, status: "PAUSED", currentlyServingNumber: null };
  ingestSessions(saved, [
    { ...session, id: "unassigned", doctorId: "another-doctor" },
    { ...session, id: "yesterday", queueDate: "2026-11-02" },
  ]);
  ingestResponse(saved, config, { appointments: [], queueSession: session });
  assert.deepEqual(localRead(saved, config).appointments, []);
  assert.deepEqual(localRead(saved, config).queueSession, { ...session, priorityInterval: 3 });
  assert.equal(localRead(saved, { ...config, params: { date: "2026-11-04" } }).queueSession, null);
  assert.equal(localRead(saved, { url: "/doctor/appointments" }).queueSession, undefined);
});

test("fresh priority settings update the saved doctor while preserving historical session policy", () => {
  const saved = { ...account(), user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
  saved.doctors = [{ ...doctor, priorityInterval: 4 }, { id: "other", priorityInterval: 2 }];
  const config = { url: "/doctor/appointments", params: { date: visit.appointmentDate } };
  ingestResponse(saved, config, { appointments: [], priorityInterval: 5,
    queueSession: { id: "session", doctorId: doctor.id, queueDate: visit.appointmentDate, status: "CLOSED", priorityInterval: 3 } });
  assert.equal(localRead(saved, config).priorityInterval, 5);
  assert.equal(localRead(saved, config).queueSession.priorityInterval, 3);
  assert.equal(saved.doctors[1].priorityInterval, 2);
  ingestResponse(saved, config, { appointments: [] });
  assert.equal(localRead(saved, config).priorityInterval, 5, "Older responses must not reset the saved policy.");
  const update = { method: "patch", url: "/doctor/queue-priority-settings", data: { priorityInterval: 2, expectedPriorityInterval: 5 } };
  assert.equal(commandKind(update, saved.user), null, "Settings cannot be queued offline.");
  assert.equal(canCacheRequest({ url: update.url }, saved.user), false);
});

test("new offline sessions inherit the assigned doctor's saved priority interval", () => {
  for (const role of ["DOCTOR_SECRETARY", "OPD_STAFF"]) {
    const saved = priorityWalkInAccount(role);
    saved.doctors[0] = { ...saved.doctors[0], priorityInterval: 5 };
    const result = projectCommand(saved, { url: role === "DOCTOR_SECRETARY" ? "/doctor/walk-ins" : "/staff/walk-ins", data: {
      doctorId: doctor.id, existingPatientId: patient.id, bookingPath: "SCHEDULE", appointmentDate: hospitalClock().date,
      startTime: "11:00", endTime: "11:30", priorityCategory: "SENIOR_CITIZEN",
    } }, "walkIn", { localIds: {}, createdAt: new Date().toISOString() });
    const appointment = saved.entities.appointments[result.data.appointmentId];
    assert.equal(appointment.queue.session.priorityInterval, 5);
  }
});

test("queue session receipts keep later offline status changes and accept acknowledged online changes", () => {
  const saved = { ...account(), user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
  const today = hospitalClock().date;
  const config = { url: "/doctor/appointments", params: { date: today } };
  const update = { method: "patch", url: "/doctor/queue-sessions/session/status" };
  ingestResponse(saved, config, { appointments: [], queueSession: { id: "session", doctorId: doctor.id, queueDate: today, status: "OPEN" } });
  const response = { session: { id: "session", status: "PAUSED" } };
  const acknowledged = getQueueSessionUpdate(update, saved.user, response);
  assert.deepEqual(acknowledged, response.session);
  assert.equal(getQueueSessionUpdate(update, saved.user, { session: { id: "another-session", status: "OPEN" } }), null);
  ingestSessions(saved, [acknowledged]);
  assert.equal(localRead(saved, config).queueSession.status, "PAUSED");

  for (const [id, status] of [["resume", "OPEN"], ["pause", "PAUSED"]]) {
    const action = { id, url: update.url, state: "PENDING" };
    const result = projectCommand(saved, { ...update, data: { status } }, "session", action);
    saved.outbox.push({ ...action, changed: result.changed });
  }
  saved.outbox[0].state = "APPLIED";
  reconcilePwaReceipt(saved, saved.outbox[0], { response: { data: { session: { id: "session", status: "OPEN" } } } });
  assert.equal(localRead(saved, config).queueSession.status, "PAUSED");
});

test("a replay corrects a provisional ticket without undoing a later local consultation", () => {
  const saved = account();
  const first = { id: "register", url: "/staff/walk-ins", localIds: { appointmentId: "provisional-visit" }, state: "APPLIED" };
  saved.outbox = [first, { id: "serve", state: "PENDING", changed: ["queue:provisional-queue", "appointment:provisional-visit"] }];
  saved.mappings = { "provisional-visit": "visit", "provisional-queue": "queue" };
  ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [{ ...visit, status: "IN_CONSULTATION", queue: { id: "queue", queueNumber: 1, status: "SERVING" } }] });
  reconcilePwaReceipt(saved, first, { response: { data: { appointmentId: "visit", queueNumber: 24, appointment: { ...visit, status: "IN_QUEUE" } } } });
  assert.equal(saved.entities.appointments.visit.queue.queueNumber, 24);
  assert.equal(saved.entities.appointments.visit.queue.status, "SERVING");
  assert.equal(saved.entities.appointments.visit.status, "IN_CONSULTATION");
});

test("new offline walk-ins join behind existing patients even when the saved order is incomplete", () => {
  for (const savedOrder of [[], ["priority-queue"]]) {
    const saved = account();
    const today = hospitalClock().date;
    saved.doctors[0] = { ...doctor, schedules: [{ dayOfWeek: new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", weekday: "long" }).format(new Date()).toUpperCase(),
      startTime: "00:00", endTime: "23:59", registrationOpenTime: "00:00", bookingMethod: "SCHEDULE", effectiveFrom: "2020-01-01", isActive: true }] };
    const queue = { id: "queue", queueNumber: 17, status: "WAITING", patient, appointment: { ...visit, appointmentDate: today, status: "IN_QUEUE", bookingPath: "SCHEDULE" } };
    const second = { ...queue, id: "priority-queue", queueNumber: 18, appointment: { ...queue.appointment, id: "priority-visit" } };
    ingestResponse(saved, { url: "/staff/visit-monitor/queues" }, { sessions: [{ id: "session", doctor, doctorId: doctor.id, queueDate: today, status: "OPEN", scheduleQueueOrder: savedOrder, entries: [queue, second] }] });
    const action = { localIds: {} };
    projectCommand(saved, { url: "/staff/walk-ins", data: { doctorId: doctor.id, appointmentDate: today, bookingPath: "SCHEDULE", newPatient: {
      firstName: "New", lastName: "Fictional", contactNumber: "09987654321", dateOfBirth: "2000-01-01", addressLine: "Fictional street",
    } } }, "walkIn", action);
    const result = localRead(saved, { url: "/staff/visit-monitor/queues", params: { date: today } });
    assert.deepEqual(result.sessions[0].entries.map(q => q.queueNumber), savedOrder.length ? [18, 17, 19] : [17, 18, 19]);
  }
});

test("offline secretary walk-ins use the assigned doctor even when the form posts a blank doctor ID", () => {
  for (const submittedDoctorId of ["", undefined, "another-doctor"]) {
    const saved = account();
    saved.user.role = "DOCTOR_SECRETARY";
    saved.grant.doctorId = doctor.id;
    const today = hospitalClock().date;
    const assignedDoctor = { ...doctor, schedules: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map(dayOfWeek => ({
      dayOfWeek, startTime: "00:00", endTime: "23:59", bookingMethod: "SCHEDULE", effectiveFrom: "2020-01-01", isActive: true,
    })) };
    saved.doctors = [assignedDoctor, { ...assignedDoctor, id: "another-doctor" }];
    ingestResponse(saved, { url: "/doctor/walk-in-patients" }, { patients: [patient] });
    const action = { localIds: {}, createdAt: new Date().toISOString() };
    const result = projectCommand(saved, { url: "/doctor/walk-ins", data: {
      doctorId: submittedDoctorId, existingPatientId: patient.id, appointmentDate: today, bookingPath: "SCHEDULE",
    } }, "walkIn", action);
    const registered = saved.entities.appointments[result.data.appointmentId];
    assert.equal(registered.doctor.id, doctor.id);
    assert.equal(registered.queue.session.doctorId, doctor.id);
    assert.equal(registered.queue.queueNumber, 1);
    assert.equal(registered.status, "IN_QUEUE");
  }
});

test("offline secretary walk-ins cannot substitute a doctor when no assigned doctor is saved", () => {
  const saved = account();
  saved.user.role = "DOCTOR_SECRETARY";
  ingestResponse(saved, { url: "/doctor/walk-in-patients" }, { patients: [patient] });
  assert.throws(() => projectCommand(saved, { url: "/doctor/walk-ins", data: {
    doctorId: doctor.id, existingPatientId: patient.id, appointmentDate: hospitalClock().date, bookingPath: "SCHEDULE",
  } }, "walkIn", { localIds: {} }), /Select a doctor saved on this device/);
  assert.deepEqual(saved.entities.appointments, {});
});

function priorityWalkInAccount(role) {
  const saved = account();
  saved.user = { id: `${role}-user`, role };
  saved.grant.doctorId = doctor.id;
  saved.doctors = [{ ...doctor, isAcceptingAppointments: true, schedules:
    ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].flatMap(dayOfWeek => [
      { dayOfWeek, startTime: "00:00", endTime: "23:59", registrationOpenTime: "00:00", bookingMethod: "SCHEDULE", effectiveFrom: "2020-01-01", isActive: true },
      { dayOfWeek, startTime: "11:00", endTime: "12:00", slotDurationMinutes: 30, bookingMethod: "APPOINTMENT", effectiveFrom: "2020-01-01", isActive: true },
    ]) }];
  ingestResponse(saved, { url: "/doctor/walk-in-patients" }, { patients: [patient] });
  return saved;
}

test("offline walk-ins enforce the daily limit across doctors and booking methods", () => {
  const today = hospitalClock().date;
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  for (const role of ["DOCTOR_SECRETARY", "OPD_STAFF"]) {
    for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
      for (const previousPath of ["SCHEDULE", "APPOINTMENT"]) {
        for (const status of ["IN_QUEUE", "IN_CONSULTATION", "CONFIRMED", "COMPLETED", "NO_SHOW", "EXPIRED", "CANCELLED", "REJECTED"]) {
          const saved = priorityWalkInAccount(role);
          const appointmentDate = bookingPath === "SCHEDULE" ? today : tomorrow.toISOString().slice(0, 10);
          ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [{ ...visit,
            doctor: { id: "another-doctor" }, appointmentDate, bookingPath: previousPath, status,
          }] });
          const previous = structuredClone(saved.entities);
          const register = () => projectCommand(saved, { url: role === "DOCTOR_SECRETARY" ? "/doctor/walk-ins" : "/staff/walk-ins", data: {
            doctorId: doctor.id, existingPatientId: patient.id, bookingPath, appointmentDate,
            startTime: "11:00", endTime: "11:30", priorityCategory: "SENIOR_CITIZEN",
          } }, "walkIn", { localIds: {}, createdAt: new Date().toISOString() });
          const allowed = ["CANCELLED", "REJECTED"].includes(status) ||
            bookingPath === "APPOINTMENT" && previousPath === "APPOINTMENT" && status === "COMPLETED";
          if (allowed) {
            const result = register();
            assert.ok(result.data.appointmentId);
            assert.equal(Object.keys(saved.entities.appointments).length, 2);
          } else {
            assert.throws(register, /already have a visit on this date/);
            assert.deepEqual(saved.entities, previous, "A blocked registration must leave no extra ticket or priority claim.");
          }
        }
      }
    }
  }
});

test("offline walk-in priority is verified for staff and secretary registration, for every priority category", () => {
  const today = hospitalClock().date;
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    for (const role of ["DOCTOR_SECRETARY", "OPD_STAFF"]) {
      for (const priorityCategory of ["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT", undefined]) {
        const saved = priorityWalkInAccount(role);
        const secretary = role === "DOCTOR_SECRETARY";
        const action = { localIds: {}, createdAt: new Date().toISOString() };
        const result = projectCommand(saved, { url: secretary ? "/doctor/walk-ins" : "/staff/walk-ins", data: {
          doctorId: doctor.id, existingPatientId: patient.id, bookingPath, priorityCategory,
          appointmentDate: bookingPath === "SCHEDULE" ? today : tomorrow.toISOString().slice(0, 10),
          startTime: "11:00", endTime: "11:30",
          // Verification is derived from the registering role, never posted fields.
          verifyPriorityInPerson: false, status: "PENDING", verifiedById: "spoofed-user",
        } }, "walkIn", action);
        const registered = saved.entities.appointments[result.data.appointmentId];
        const claims = Object.values(saved.entities.priorities);
        assert.equal(claims.length, priorityCategory ? 1 : 0);
        assert.equal(Boolean(registered.queue), bookingPath === "SCHEDULE");
        if (!priorityCategory) {
          assert.equal(action.localIds.priorityRequestId, undefined);
          continue;
        }
        const claim = claims[0];
        assert.equal(action.localIds.priorityRequestId, claim.id);
        assert.equal(claim.category, priorityCategory);
        assert.equal(claim.status, "APPROVED");
        assert.equal(claim.canReview, false);
        assert.equal(claim.verifiedById, saved.user.id);
        assert.equal(claim.verifiedAt, action.createdAt);
        assert.equal(claim.verificationNote, "Verified in person during walk-in registration.");
        assert.equal((registered.queue?.priority ?? registered.priority).id, claim.id);
        assert.equal(claim.queue?.id ?? null, registered.queue?.id ?? null);
        assert.equal(localRead(saved, { url: "/doctor/priority-requests", params: { status: "PENDING" } }).requests.length, 0);
        assert.equal(localRead(saved, { url: "/doctor/priority-requests", params: { status: "APPROVED" } }).requests.length, 1);
        assert.ok(result.changed.includes(`priorityRequest:${claim.id}`));
      }
    }
  }
});

for (const role of ["DOCTOR_SECRETARY", "OPD_STAFF"]) test(`verified ${role} walk-in priority uses the existing forward queue placement offline`, () => {
  const saved = priorityWalkInAccount(role);
  const today = hospitalClock().date;
  const entries = [1, 2, 3, 4].map(queueNumber => ({
    id: `queue-${queueNumber}`, queueNumber, status: "WAITING", lane: "SCHEDULE",
    patient: { id: `patient-${queueNumber}`, name: `Fictional patient ${queueNumber}` },
    appointment: { ...visit, id: `visit-${queueNumber}`, patient: { id: `patient-${queueNumber}` }, appointmentDate: today, status: "IN_QUEUE", bookingPath: "SCHEDULE" },
  }));
  ingestResponse(saved, { url: "/doctor/visit-monitor/queues" }, { sessions: [{
    id: "session", doctor, doctorId: doctor.id, queueDate: today, status: "OPEN", lastIssuedNumber: 4,
    scheduleQueueOrder: entries.map(q => q.id), entries,
  }] });
  projectCommand(saved, { url: role === "DOCTOR_SECRETARY" ? "/doctor/walk-ins" : "/staff/walk-ins", data: {
    doctorId: doctor.id, existingPatientId: patient.id, appointmentDate: today, bookingPath: "SCHEDULE", priorityCategory: "PERSON_WITH_DISABILITY",
  } }, "walkIn", { localIds: {}, createdAt: new Date().toISOString() });
  const board = localRead(saved, { url: "/doctor/visit-monitor/queues", params: { date: today } });
  assert.deepEqual(board.sessions[0].entries.map(q => q.queueNumber), [1, 2, 5, 3, 4]);
});

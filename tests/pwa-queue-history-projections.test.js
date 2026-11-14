import assert from "node:assert/strict";
import { test } from "node:test";
import { ingestResponse, localRead, projectCommand } from "../client/src/services/pwaOffline/projections.js";

const today = "2026-11-04";
const patient = { id: "patient", name: "Benito Santos Reyes", contactNumber: "09123456789", email: "benito@example.test" };
const doctor = { id: "doctor", name: "Fictional doctor" };
const appointment = overrides => ({
  id: "visit", patient, doctor, appointmentDate: today, createdAt: "2026-11-04T00:00:00Z", bookingPath: "SCHEDULE", status: "COMPLETED", ...overrides,
});
function cache(appointments) {
  const saved = { user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id }, doctors: [doctor] };
  ingestResponse(saved, { url: "/doctor/appointments" }, { appointments });
  return saved;
}
const history = (saved, params = {}) => localRead(saved, { url: "/doctor/appointments", params: { view: "QUEUE_HISTORY", ...params } });
function useHospitalToday(context) {
  // Manila is already November 4 while the UTC date is still November 3.
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-03T16:15:00Z") });
}

test("offline no-show confirmation requires a called online visit and leaves booking restrictions for server synchronization", context => {
  useHospitalToday(context);
  const saved = cache([appointment({ status: "IN_QUEUE", source: "ONLINE", queue: {
    id: "queue", status: "WAITING", queueNumber: 1, session: { id: "session", status: "OPEN", queueDate: today },
  } })]);
  const config = { method: "patch", url: "/doctor/queues/queue/status", data: { status: "SKIPPED", confirmAbsence: true } };
  const action = { id: "action", createdAt: new Date().toISOString() };
  assert.throws(() => projectCommand(saved, config, "queue", action), /Only a called online clinic visit/);
  const queue = saved.entities.appointments.visit.queue;
  queue.status = "CALLED";
  queue.calledAt = action.createdAt;
  saved.entities.appointments.visit.source = "WALK_IN";
  assert.throws(() => projectCommand(saved, config, "queue", action), /Only a called online clinic visit/);
  saved.entities.appointments.visit.source = "ONLINE";
  saved.entities.sessions.session.status = "PAUSED";
  const result = projectCommand(saved, config, "queue", action);
  assert.equal(result.data.queue.status, "SKIPPED");
  assert.equal(saved.entities.appointments.visit.status, "NO_SHOW");
  assert.equal(result.data.bookingRestriction, undefined);
  assert.deepEqual(result.changed, ["queue:queue", "queueSession:session", "appointment:visit"]);
});

test("offline queue shows the assigned doctor's cancelled clinic date from the saved board or schedule", () => {
  const saved = cache([]);
  const board = { url: "/doctor/appointments", params: { date: today } };
  saved.doctors = [{ ...doctor, scheduleExceptions: [
    { exceptionDate: today, type: "UNAVAILABLE", startTime: null, endTime: null },
    { exceptionDate: "2026-11-05", type: "UNAVAILABLE", startTime: "08:00", endTime: "09:00" },
  ] }];
  assert.equal(localRead(saved, board).clinicDateCancelled, true);
  assert.equal(localRead(saved, { ...board, params: { date: "2026-11-05" } }).clinicDateCancelled, false);
  saved.responses = [{ ...board, data: { clinicDateCancelled: false } }];
  assert.equal(localRead(saved, board).clinicDateCancelled, false);
});

test("offline queue history includes only closed schedule visits through the hospital day for the assigned doctor", context => {
  useHospitalToday(context);
  const statuses = ["COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED", "REJECTED"];
  const saved = cache([
    ...statuses.map((status, i) => appointment({ id: `closed-${i}`, status })),
    appointment({ id: "past-active", status: "IN_QUEUE", appointmentDate: "2026-11-03" }),
    appointment({ id: "past-confirmed", status: "CONFIRMED", appointmentDate: "2026-11-03" }),
    appointment({ id: "appointment-lane", bookingPath: "APPOINTMENT" }),
    appointment({ id: "future-closed", appointmentDate: "2026-11-05" }),
    appointment({ id: "other-doctor", doctor: { id: "another-doctor" } }),
  ]);
  const result = history(saved);
  assert.deepEqual(result.appointments.map(row => row.id), ["closed-4", "closed-3", "closed-2", "closed-1", "closed-0"]);
  assert.deepEqual(result.pageInfo, { page: 1, pageSize: 10, total: 5, pageCount: 1 });
  assert.deepEqual(result.summary, { total: 5, COMPLETED: 1, CANCELLED: 1, NO_SHOW: 1, EXPIRED: 1, REJECTED: 1 });
  assert.equal(result.offlineSnapshot, true);
  assert.equal(history(saved, { date: "2026-11-05" }).pageInfo.total, 0);
});

test("offline queue history applies date, name tokens, and status before pagination and summary", context => {
  useHospitalToday(context);
  const saved = cache([
    ...[1, 2, 3].map(i => appointment({ id: `matching-${i}` })),
    appointment({ id: "other-date", appointmentDate: "2026-11-03" }),
    appointment({ id: "other-status", status: "CANCELLED" }),
    appointment({ id: "other-patient", patient: { ...patient, name: "Ana Cruz" } }),
  ]);
  const filters = { date: today, search: "  REYES   benito  ", status: "COMPLETED", page: 2, pageSize: 2 };
  const result = history(saved, filters);
  assert.deepEqual(result.appointments.map(row => row.id), ["matching-1"]);
  assert.deepEqual(result.pageInfo, { page: 2, pageSize: 2, total: 3, pageCount: 2 });
  assert.deepEqual(result.summary, { total: 3, COMPLETED: 3 });
  for (const search of ["09123456789", "benito@example.test", "name"]) {
    assert.equal(history(saved, { search }).pageInfo.total, 0, "Only patient name fields are searchable.");
  }
});

test("offline queue history sorts by visit date then creation time and ID with bounded default pages", context => {
  useHospitalToday(context);
  const saved = cache([
    appointment({ id: "previous-day-newer-created", appointmentDate: "2026-11-03", createdAt: "2026-11-05T00:00:00Z" }),
    appointment({ id: "today-a" }),
    appointment({ id: "today-b" }),
    appointment({ id: "today-older-created", createdAt: "2026-11-03T00:00:00Z" }),
  ]);
  assert.deepEqual(history(saved).appointments.map(row => row.id), ["today-b", "today-a", "today-older-created", "previous-day-newer-created"]);

  const many = cache(Array.from({ length: 61 }, (_, i) => appointment({ id: `visit-${String(i).padStart(2, "0")}` })));
  assert.equal(history(many).appointments.length, 10);
  const capped = history(many, { page: 2, pageSize: 100 });
  assert.equal(capped.appointments.length, 11);
  assert.deepEqual(capped.pageInfo, { page: 2, pageSize: 50, total: 61, pageCount: 2 });

  // Legacy callers still receive their unpaged set with creation time first.
  const legacy = localRead(saved, { url: "/doctor/appointments" });
  assert.equal(legacy.appointments[0].id, "previous-day-newer-created");
  assert.equal(localRead(many, { url: "/doctor/appointments" }).appointments.length, 61);
});

test("offline daily queue history resolves visit dates and pages in queue order", context => {
  useHospitalToday(context);
  const saved = cache([
    appointment({ id: "first", queue: { queueNumber: 1 } }),
    appointment({ id: "second", queue: { queueNumber: 2 }, createdAt: "2026-11-04T01:00:00Z" }),
    appointment({ id: "previous", appointmentDate: "2026-11-02" }),
    appointment({ id: "earliest", appointmentDate: "2026-10-30" }),
  ]);
  const daily = params => localRead(saved, { url: "/doctor/appointments", params: { view: "QUEUE_HISTORY_DAY", ...params } });
  const result = daily({ pageSize: 1 });
  assert.equal(result.visitDate, today);
  assert.equal(result.previousVisitDate, "2026-11-02");
  assert.equal(result.nextVisitDate, null);
  assert.deepEqual(result.appointments.map(row => row.id), ["first"]);
  assert.deepEqual(daily({ pageSize: 1, page: 2 }).appointments.map(row => row.id), ["second"]);
  assert.equal(daily({ date: "2026-11-02" }).nextVisitDate, today);
  assert.equal(daily({ date: "2026-11-02" }).previousVisitDate, "2026-10-30");
  const noMatches = daily({ search: "No matching patient" });
  assert.equal(noMatches.visitDate, today);
  assert.deepEqual(noMatches.appointments, []);
  const emptyDay = daily({ date: "2026-11-01" });
  assert.equal(emptyDay.visitDate, "2026-11-01");
  assert.equal(emptyDay.previousVisitDate, "2026-10-30");
  assert.equal(emptyDay.nextVisitDate, "2026-11-02");
  assert.throws(() => daily({ date: "2026-11-05" }), /Select today or an earlier/);
  assert.equal(localRead(cache([]), { url: "/doctor/appointments", params: { view: "QUEUE_HISTORY_DAY" } }).visitDate, null);
});

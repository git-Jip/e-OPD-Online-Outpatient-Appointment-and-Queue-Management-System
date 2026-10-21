import test from "node:test";
import assert from "node:assert/strict";
import { assertLocalQueueAction, assertLocalQueueTransition, assertLocalArrival, assertLocalPriority, orderQueueBoard } from "../../../shared/localQueuePolicy.js";
import { orderQueueBoard as onlineOrder } from "../../src/services/queueOrderService.js";

const rejected = (call, code = "LAN_QUEUE_CONFLICT", status = 409) => assert.throws(call, error => error.code === code && error.statusCode === status);
const secretary = { roleCode: "DOCTOR_SECRETARY", permission: "DOCTOR_MODULE_ACCESS" };
const doctor = { roleCode: "DOCTOR", permission: "DOCTOR_MODULE_ACCESS" };
const staff = { roleCode: "OPD_STAFF", permission: "OPD_OPERATIONS_ACCESS" };

test("signed actor role and exact permission restrict each local queue action", () => {
  for (const actor of [secretary, doctor, staff]) assertLocalQueueAction(actor, "queue_read");
  for (const action of ["arrival", "walk_in"]) {
    for (const actor of [secretary, staff]) assertLocalQueueAction(actor, action);
    rejected(() => assertLocalQueueAction(doctor, action), "LAN_QUEUE_FORBIDDEN", 403);
  }
  for (const action of ["queue_status", "session_status", "priority"]) {
    assertLocalQueueAction(secretary, action);
    for (const actor of [doctor, staff]) rejected(() => assertLocalQueueAction(actor, action), "LAN_QUEUE_FORBIDDEN", 403);
  }
  for (const actor of [null, {}, { role: "DOCTOR_SECRETARY", permission: "DOCTOR_MODULE_ACCESS" },
    { ...secretary, permission: "OPD_OPERATIONS_ACCESS" }, { ...staff, permission: "DOCTOR_MODULE_ACCESS" },
    { roleCode: "ADMIN", permission: "DOCTOR_MODULE_ACCESS" }, { roleCode: "toString", permission: "x" }]) {
    rejected(() => assertLocalQueueAction(actor, "queue_read"), "LAN_QUEUE_FORBIDDEN", 403);
  }
  for (const action of ["diagnosis", "toString", undefined]) rejected(() => assertLocalQueueAction(secretary, action), "LAN_QUEUE_FORBIDDEN", 403);
});

test("queue transitions preserve active patient, paused session, and terminal boundaries", () => {
  const allowed = { WAITING: ["CALLED", "SKIPPED", "CANCELLED"], CALLED: ["SERVING", "SKIPPED", "CANCELLED"], SERVING: ["CANCELLED"], SKIPPED: ["CALLED", "CANCELLED"] };
  const statuses = ["WAITING", "CALLED", "SERVING", "SKIPPED", "COMPLETED", "CANCELLED"];
  for (const from of statuses) for (const to of statuses) {
    const call = () => assertLocalQueueTransition({ from, to, sessionStatus: "OPEN" });
    if (allowed[from]?.includes(to)) call(); else rejected(call);
  }
  for (const sessionStatus of ["CLOSED", "UNKNOWN", undefined]) rejected(() => assertLocalQueueTransition({ from: "WAITING", to: "CALLED", sessionStatus }));
  rejected(() => assertLocalQueueTransition({ from: "WAITING", to: "CALLED", sessionStatus: "PAUSED" }));
  assertLocalQueueTransition({ from: "CALLED", to: "SERVING", sessionStatus: "PAUSED" });
  assertLocalQueueTransition({ from: "SERVING", to: "CANCELLED", sessionStatus: "PAUSED" });
  for (const [from, to] of [["WAITING", "CALLED"], ["SKIPPED", "CALLED"], ["CALLED", "SERVING"]])
    rejected(() => assertLocalQueueTransition({ from, to, sessionStatus: "OPEN", otherActive: true }));
  rejected(() => assertLocalQueueTransition({ from: "SERVING", to: "COMPLETED", sessionStatus: "OPEN" }));
});

test("arrival uses Manila day and inclusive reserved appointment window with recovery paths", () => {
  const appointment = { appointmentDate: "2026-10-21", startTime: "08:00", bookingPath: "APPOINTMENT", status: "CONFIRMED" };
  const at = time => new Date(`2026-10-21T${time}:00+08:00`);
  for (const time of ["07:30", "08:00", "08:15"]) assertLocalArrival(appointment, at(time));
  for (const time of ["07:29", "08:16"]) rejected(() => assertLocalArrival(appointment, at(time)));
  assertLocalArrival({ ...appointment, appointmentDate: new Date("2026-10-21T00:00:00Z") }, at("07:30"));
  assertLocalArrival({ ...appointment, startTime: "00:00", bookingPath: "SCHEDULE" }, at("23:59"));
  assertLocalArrival({ ...appointment, status: "CHECKED_IN" }, at("23:59"));
  rejected(() => assertLocalArrival(appointment, new Date("2026-10-20T15:59:00Z")));
  assertLocalArrival({ ...appointment, bookingPath: "SCHEDULE" }, new Date("2026-10-20T16:00:00Z"));
  rejected(() => assertLocalArrival(appointment, new Date("2026-10-21T16:00:00Z")));
  for (const status of ["PENDING", "IN_QUEUE", "COMPLETED", "CANCELLED"]) rejected(() => assertLocalArrival({ ...appointment, status }, at("08:00")));
  for (const now of [undefined, new Date("invalid"), "2026-10-21"]) rejected(() => assertLocalArrival(appointment, now));
  rejected(() => assertLocalArrival({ ...appointment, bookingPath: "UNKNOWN" }, at("08:00")));
  rejected(() => assertLocalArrival({ ...appointment, startTime: "25:00" }, at("08:00")));
});

test("priority claims require supported category, waiting patient, and a single pending review", () => {
  for (const category of ["SENIOR_CITIZEN", "PERSON_WITH_DISABILITY", "PREGNANT"]) {
    for (const queueStatus of ["WAITING", "CALLED"]) {
      assertLocalPriority({ category, queueStatus });
      for (const decision of ["APPROVED", "REJECTED"]) assertLocalPriority({ category, queueStatus, priorStatus: "PENDING", decision });
    }
  }
  const claim = { category: "PREGNANT", queueStatus: "WAITING" };
  for (const priorStatus of ["PENDING", "APPROVED", "REJECTED"]) rejected(() => assertLocalPriority({ ...claim, priorStatus }));
  for (const priorStatus of [null, "APPROVED", "REJECTED"]) rejected(() => assertLocalPriority({ ...claim, priorStatus, decision: "APPROVED" }));
  for (const queueStatus of ["SERVING", "SKIPPED", "COMPLETED", "CANCELLED"]) rejected(() => assertLocalPriority({ ...claim, queueStatus }));
  rejected(() => assertLocalPriority({ ...claim, category: "OTHER" }));
  rejected(() => assertLocalPriority({ ...claim, priorStatus: "PENDING", decision: "PENDING" }));
});

test("local board uses the exact online priority interleaving and reserved lane order", () => {
  const entry = (queueNumber, priority = false, bookingPath = "SCHEDULE", startTime = "08:00", status = "WAITING") => ({
    id: String(queueNumber), queueNumber, status, appointment: { bookingPath, startTime }, priorityRequest: priority ? { status: "APPROVED" } : null,
  });
  const rows = [entry(1), entry(2), entry(3), entry(4), entry(5, true), entry(6, true), entry(7, false, "APPOINTMENT"), entry(8, false, "SCHEDULE", "08:00", "SERVING"), entry(9, false, "SCHEDULE", "08:00", "COMPLETED")];
  assert.equal(orderQueueBoard, onlineOrder);
  const board = orderQueueBoard(rows);
  assert.deepEqual(board.map(row => row.queueNumber), [8, 7, 1, 2, 5, 3, 4, 6, 9]);
  assert.deepEqual(board.map(row => row.boardPosition), [1, 2, 3, 4, 5, 6, 7, 8, null]);
  assert.equal(rows[0].boardPosition, undefined);
});

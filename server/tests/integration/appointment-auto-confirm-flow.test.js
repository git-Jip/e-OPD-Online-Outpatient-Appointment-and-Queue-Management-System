import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { mock } from "node:test";
import pg from "pg";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { bookPatientAppointment, cancelPatientAppointment } from "../../src/services/appointmentService.js";
import { assignSecretaryAppointmentToQueue, cancelDoctorAppointment, notifySecretaryQueueEntry, registerSecretaryWalkIn, updateSecretaryQueueEntryStatus } from "../../src/services/doctorModuleService.js";
import { getPatientQueues } from "../../src/services/queueService.js";
import { updateQueueEntryStatus } from "../../src/services/staffService.js";
import { checkStaffNotifications } from "../../src/services/staffNotificationService.js";
import { app } from "../../src/app.js";
import jwt from "jsonwebtoken";
import { getSessionVersion } from "../../src/services/authService.js";
import { listUserNotifications, markNotificationRead } from "../../src/services/notificationService.js";

assert.equal(env.NODE_ENV, "test");
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false);
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /_test$/);
const tag = randomUUID().slice(0, 8);
const today = getBusinessDateText();
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T12:00:00+08:00`) });
const date = new Date(`${today}T00:00:00Z`);
date.setUTCDate(date.getUTCDate() + 1);
const tomorrow = date.toISOString().slice(0, 10);
const sql = new pg.Client({ connectionString: env.DATABASE_URL });
let server;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };
async function user(code, name, profile, extra = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  return prisma.user.create({ data: {
    email: `auto-confirm-${tag}-${name}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile, ...extra,
  }, include: { doctor: true, patient: true, doctorSecretary: true } });
}
const names = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

try {
  await sql.connect();
  await ensureSystemRoles();
  const doctors = [];
  for (let index = 0; index < 2; index++) {
    const doctor = await user("DOCTOR", `doctor-${index}`, { doctor: { create: {
      firstName: "Test", lastName: `Doctor${index}`, contactNumber: `DOC-${tag}-${index}`,
      licenseNumber: `${tag}-${index}`, specialization: "General Medicine", roomNumber: "OPD-7",
    } } });
    doctors.push(doctor);
    await prisma.doctorSchedule.create({ data: {
      doctorId: doctor.doctor.id, createdById: doctor.id, dayOfWeek: names[date.getUTCDay()],
      startTime: "09:00", endTime: "12:00", slotDurationMinutes: 30,
      bookingMethod: "APPOINTMENT", effectiveFrom: date, maxPatients: 10,
    } });
  }
  const secretaries = [];
  for (let index = 0; index < 6; index++) {
    secretaries.push(await user("DOCTOR_SECRETARY", `secretary-${index}`, { doctorSecretary: { create: {
      firstName: "Test", lastName: `Secretary${index}`, contactNumber: `SEC-${tag}-${index}`,
      employeeNumber: `${tag}-${index}`, assignedDoctorId: doctors[index === 4 ? 1 : 0].doctor.id,
      isActive: index !== 2,
    } } }, index === 3 ? { status: "SUSPENDED" } : index === 5 ? { deletedAt: new Date() } : {}));
  }
  const patients = [];
  for (let index = 0; index < 6; index++) patients.push(await user("PATIENT", `patient-${index}`, { patient: { create: {
    firstName: "Test", lastName: `Patient${index}`, contactNumber: `PAT-${tag}-${index}`,
    addressLine: "Test address", dateOfBirth: new Date("1990-01-01"),
  } } }));
  const details = (time) => ({ doctorId: doctors[0].doctor.id, appointmentDate: tomorrow,
    bookingPath: "APPOINTMENT", startTime: time, reasonForVisit: "Routine checkup" });
  const notices = (id, title) => prisma.notification.findMany({ where: { appointmentId: id, ...(title ? { title } : {}) } });
  let booked;
  await check("booking confirms immediately and notifies its doctor and active assigned secretaries", async () => {
    booked = await bookPatientAppointment(patients[0].id, details("09:00"));
    assert.equal(booked.status, "CONFIRMED");
    assert.ok(booked.confirmedAt);
    assert.equal(booked.queue, null);
    assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: booked.id } }), 0);
    assert.deepEqual((await notices(booked.id, "New appointment")).map((n) => n.userId).sort(), [doctors[0].id, ...secretaries.slice(0, 2).map((s) => s.id)].sort());
    const patientNotice = (await notices(booked.id, "Appointment booked"))[0];
    assert.equal(patientNotice.userId, patients[0].id);
    assert.doesNotMatch(patientNotice.message, /queue number/i);
  });
  await check("the doctor sees the unread booking in their notification bell and only its owner can read it", async () => {
    const doctorNotices = await listUserNotifications(doctors[0].id, true);
    assert.equal(doctorNotices.unreadCount, 1);
    assert.equal(doctorNotices.notifications.length, 1);
    const notice = doctorNotices.notifications[0];
    assert.equal(notice.appointmentId, booked.id);
    assert.equal(notice.title, "New appointment");
    assert.match(notice.message, new RegExp(`${tomorrow} at 09:00`));
    assert.match(notice.message, /Test Patient0/);
    assert.equal((await listUserNotifications(doctors[1].id, true)).unreadCount, 0);
    await assert.rejects(markNotificationRead(doctors[1].id, notice.id), /not found/);
    assert.equal((await listUserNotifications(doctors[0].id, true)).unreadCount, 1);
    assert.ok((await markNotificationRead(doctors[0].id, notice.id)).readAt);
    assert.equal((await listUserNotifications(doctors[0].id, true)).unreadCount, 0);
  });
  await check("duplicate booking and unauthorized cancellation leave records and notices unchanged", async () => {
    const before = await notices(booked.id);
    await assert.rejects(bookPatientAppointment(patients[0].id, details("09:30")), /already have a visit/);
    await assert.rejects(cancelPatientAppointment(patients[1].id, booked.id), /not found/);
    await assert.rejects(cancelDoctorAppointment(secretaries[4].id, booked.id, "Doctor unavailable"), /not found/);
    assert.deepEqual(await notices(booked.id), before);
  });
  await check("the doctor is notified even when no assigned secretary is active", async () => {
    await prisma.doctorSecretary.update({ where: { userId: secretaries[4].id }, data: { isActive: false } });
    try {
      const visit = await bookPatientAppointment(patients[5].id, { ...details("09:00"), doctorId: doctors[1].doctor.id });
      assert.deepEqual((await notices(visit.id, "New appointment")).map((notice) => notice.userId), [doctors[1].id]);
      assert.equal((await notices(visit.id, "Appointment booked")).length, 1);
      await cancelPatientAppointment(patients[5].id, visit.id);
    } finally {
      await prisma.doctorSecretary.update({ where: { userId: secretaries[4].id }, data: { isActive: true } });
    }
  });
  await check("a doctor-notification failure rolls back the entire booking", async () => {
    const beforeAppointments = await prisma.appointment.count();
    const beforeNotices = await prisma.notification.count();
    const originalTransaction = prisma.$transaction;
    prisma.$transaction = function (operation, options) {
      return originalTransaction.call(prisma, (transaction) => operation(new Proxy(transaction, {
        get(target, property) {
          if (property !== "notification") return Reflect.get(target, property);
          return new Proxy(target.notification, {
            get(model, method) {
              if (method === "createMany") return async () => { throw new Error("Simulated booking notification failure"); };
              const value = Reflect.get(model, method);
              return typeof value === "function" ? value.bind(model) : value;
            },
          });
        },
      })), options);
    };
    try {
      await assert.rejects(bookPatientAppointment(patients[1].id, details("09:30")), /Simulated booking notification failure/);
    } finally {
      prisma.$transaction = originalTransaction;
    }
    assert.equal(await prisma.appointment.count(), beforeAppointments);
    assert.equal(await prisma.notification.count(), beforeNotices);
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const token = jwt.sign({ role: "DOCTOR_SECRETARY", sessionVersion: getSessionVersion(null) }, env.JWT_SECRET,
    { subject: secretaries[0].id, expiresIn: "1h" });
  await check("the old approval and rejection endpoint cannot change a confirmed visit", async () => {
    for (const status of ["CONFIRMED", "REJECTED"]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/doctor/appointments/${booked.id}/review`, {
        method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      });
      assert.equal(response.status, 410);
      assert.equal((await response.json()).details.code, "APPOINTMENT_REVIEW_RETIRED");
    }
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: booked.id } })).status, "CONFIRMED");
  });
  await check("patient cancellation immediately notifies assigned secretaries once and releases the slot", async () => {
    assert.equal((await cancelPatientAppointment(patients[0].id, booked.id, "Cannot attend")).status, "CANCELLED");
    const cancelled = await notices(booked.id, "Patient cancelled an appointment");
    assert.deepEqual(cancelled.map((n) => n.userId).sort(), secretaries.slice(0, 2).map((s) => s.id).sort());
    assert.ok(cancelled.every((n) => n.message.includes("Cannot attend")));
    await assert.rejects(cancelPatientAppointment(patients[0].id, booked.id), /can be cancelled/);
    await checkStaffNotifications(prisma);
    assert.equal((await notices(booked.id, "Patient cancelled an appointment")).length, 2);
    booked = await bookPatientAppointment(patients[0].id, details("09:00"));
    assert.equal(booked.status, "CONFIRMED");
  });
  await check("the assigned secretary can cancel a confirmed appointment and notify its patient", async () => {
    const visit = await bookPatientAppointment(patients[1].id, details("09:30"));
    const cancelled = await cancelDoctorAppointment(secretaries[0].id, visit.id, "Doctor unavailable");
    assert.equal(cancelled.status, "CANCELLED");
    assert.ok((await notices(visit.id)).some((n) => n.userId === patients[1].id && n.type === "DOCTOR_CANCELLATION"));
  });
  await check("concurrent patients cannot reserve the same time or send notices for a failed booking", async () => {
    const results = await Promise.allSettled(patients.slice(2, 4).map((patient) => bookPatientAppointment(patient.id, details("10:00"))));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const winner = results.find((result) => result.status === "fulfilled").value;
    assert.equal(winner.status, "CONFIRMED");
    assert.equal((await notices(winner.id)).length, 4);
    assert.equal((await notices(winner.id, "New appointment")).filter((notice) => notice.userId === doctors[0].id).length, 1);
    assert.equal(await prisma.appointment.count({ where: { doctorId: doctors[0].doctor.id, appointmentDate: date, startTime: "10:00" } }), 1);
  });
  await check("counter appointment bookings also confirm without issuing a queue early", async () => {
    const registered = await registerSecretaryWalkIn(secretaries[0].id, {
      existingPatientId: patients[4].patient.id, ...details("10:30"), endTime: "11:00",
    });
    const visit = await prisma.appointment.findUniqueOrThrow({ where: { id: registered.appointmentId }, include: { queue: true } });
    assert.equal(visit.status, "CONFIRMED");
    assert.ok(visit.confirmedAt);
    assert.equal(visit.queue, null);
    assert.deepEqual((await notices(visit.id, "New appointment")).map((notice) => notice.userId).sort(), [doctors[0].id, ...secretaries.slice(0, 2).map((secretary) => secretary.id)].sort());
    assert.doesNotMatch((await notices(visit.id, "Appointment booked"))[0].message, /queue number/i);
  });
  await check("pending backfill is idempotent and reversible without changing later cancellations", async () => {
    const old = new Date("2026-01-01T00:00:00Z");
    const legacy = await prisma.appointment.create({ data: { ...details("11:00"), appointmentDate: date,
      patientId: patients[5].patient.id, doctorId: doctors[0].doctor.id, bookedById: patients[5].id,
      source: "ONLINE", status: "PENDING", endTime: "11:30", updatedAt: old,
    } });
    const laterCancelled = await prisma.appointment.create({ data: { ...details("11:30"), appointmentDate: date,
      patientId: patients[5].patient.id, doctorId: doctors[0].doctor.id, bookedById: patients[5].id,
      source: "ONLINE", status: "PENDING", endTime: "12:00", updatedAt: old,
    } });
    const migration = await readFile(new URL("../../prisma/migrations/20261028020000_automatic_appointment_confirmation/migration.sql", import.meta.url), "utf8");
    await sql.query(migration);
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: legacy.id } })).status, "CONFIRMED");
    const after = await notices(legacy.id);
    await sql.query(migration);
    assert.equal((await notices(legacy.id)).length, after.length);
    await prisma.appointment.update({ where: { id: laterCancelled.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await sql.query(await readFile(new URL("../../prisma/migrations/20261028020000_automatic_appointment_confirmation/rollback.sql", import.meta.url), "utf8"));
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: legacy.id } })).status, "PENDING");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: booked.id } })).status, "CONFIRMED");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: laterCancelled.id } })).status, "CANCELLED");
    await sql.query(migration);
  });
  await check("a confirmed appointment receives its queue only when the patient checks in", async () => {
    mock.timers.setTime(new Date(`${tomorrow}T08:45:00+08:00`).getTime());
    const arrived = await assignSecretaryAppointmentToQueue(secretaries[0].id, booked.id);
    assert.equal(arrived.status, "IN_QUEUE");
    assert.equal(arrived.queue.status, "WAITING");
    assert.ok(arrived.queue.queueNumber);
    const arrival = (await notices(booked.id, "Waiting for your appointment"))[0];
    assert.equal(arrival.channel, "IN_APP");
    assert.doesNotMatch(arrival.message, /queue number|checked in|arrived/i);
    const patientQueue = (await getPatientQueues(patients[0].id))[0];
    assert.equal(patientQueue.bookingPath, "APPOINTMENT");
    assert.equal(patientQueue.status, "WAITING");
    assert.deepEqual(patientQueue.appointment, { id: booked.id, date: tomorrow, startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT" });
    await updateSecretaryQueueEntryStatus(secretaries[0].id, arrived.queue.id, "CALLED");
    const ready = (await notices(booked.id, "Doctor ready"))[0];
    assert.equal(ready.channel, "IN_APP");
    assert.match(ready.message, /proceed to room OPD-7/);
    assert.doesNotMatch(ready.message, /queue number/i);
    const internalQueue = await prisma.queue.findUniqueOrThrow({ where: { id: arrived.queue.id }, include: { queueSession: true } });
    assert.equal(internalQueue.queueSession.currentlyServingNumber, arrived.queue.queueNumber);
    assert.equal((await getPatientQueues(patients[0].id))[0].currentlyServingBookingPath, "APPOINTMENT");
    await notifySecretaryQueueEntry(secretaries[0].id, arrived.queue.id, "TURN");
    assert.ok((await notices(booked.id, "Doctor ready")).every(notice => /room OPD-7/.test(notice.message) && !/queue number/i.test(notice.message)));
    assert.equal(await prisma.notification.count({ where: { queueEntryId: arrived.queue.id, channel: "SMS", deduplicationKey: `sms:queue-turn:${arrived.queue.id}` } }), 1);
    await updateSecretaryQueueEntryStatus(secretaries[0].id, arrived.queue.id, "SKIPPED");
    await prisma.doctor.update({ where: { id: doctors[0].doctor.id }, data: { roomNumber: null } });
    const staff = await user("OPD_STAFF", "staff", { opdStaff: { create: {
      firstName: "Test", lastName: "Staff", contactNumber: `STAFF-${tag}`, employeeNumber: `STAFF-${tag}`, position: "Reception",
    } } });
    await updateQueueEntryStatus(staff.id, arrived.queue.id, "CALLED");
    const fallback = (await notices(booked.id, "Doctor ready")).find(notice => notice.message.includes("proceed to the clinic"));
    assert.ok(fallback);
    assert.doesNotMatch(fallback.message, /queue number/i);
  });
  console.log(`${checks} automatic-confirmation and cancellation checks passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await sql.end();
  await prisma.$disconnect();
  mock.timers.reset();
}

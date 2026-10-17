import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  cleanUpFixtures,
  createClient,
  seedPersonnel,
} from "./support/patient-directory-archive-fixtures.js";

const stamp = Date.now().toString().slice(-8);
const prefix = `slot-${stamp}`;
const password = "AppointmentSlot123!";
const emails = {
  doctorEmail: `${prefix}-doctor@eopd.test`,
  staffEmail: `${prefix}-staff@eopd.test`,
  secretaryEmail: `${prefix}-secretary@eopd.test`,
  adminEmail: `${prefix}-admin@eopd.test`,
};
const future = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
future.setUTCDate(future.getUTCDate() + 1);
const dateText = future.toISOString().slice(0, 10);
const dayNames = [
  "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY",
];
const createdUserIds = [];
let doctorId;
let server;

async function createPatient(index) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  return prisma.user.create({
    data: {
      email: `${prefix}-patient-${index}@eopd.test`,
      passwordHash: await hash(password, 4),
      roleId: role.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Slot",
          lastName: `Patient${index}`,
          contactNumber: `095${index}${stamp}`,
          addressLine: "Poblacion, Balayan, Batangas",
          dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
}

async function main() {
  await ensureSystemRoles();
  const seeded = await seedPersonnel({ stamp, password, ...emails });
  createdUserIds.push(...seeded.createdUserIds);
  doctorId = seeded.doctorId;
  const doctor = await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } });
  const patients = [];
  for (let index = 1; index <= 3; index += 1) {
    const patient = await createPatient(index);
    patients.push(patient);
    createdUserIds.push(patient.id);
  }
  await prisma.doctorSchedule.create({
    data: {
      doctorId,
      dayOfWeek: dayNames[future.getUTCDay()],
      startTime: "09:00",
      endTime: "11:10",
      patientBookingOpensAt: "00:00",
      bookingMethod: "APPOINTMENT",
      slotDurationMinutes: 30,
      maxPatients: 3,
      effectiveFrom: future,
      createdById: doctor.userId,
    },
  });
  await prisma.scheduleException.create({
    data: {
      doctorId,
      exceptionDate: future,
      type: "UNAVAILABLE",
      startTime: "09:45",
      endTime: "10:00",
      createdById: doctor.userId,
    },
  });
  const legacy = await prisma.appointment.create({
    data: {
      patientId: patients[0].patient.id,
      doctorId,
      appointmentDate: future,
      startTime: "10:10",
      endTime: "10:20",
      source: "ONLINE",
      bookingPath: "APPOINTMENT",
      status: "PENDING",
      bookedById: patients[0].id,
    },
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { request, expectRejection, authHeaders } = createClient(
    `http://127.0.0.1:${server.address().port}/api`, password,
  );
  const headers = await Promise.all(
    patients.map((patient) => authHeaders(patient.email)),
  );
  const availability = await request(
    `/doctors/${doctorId}/availability?date=${dateText}`,
    { headers: headers[0] },
  );
  assert.deepEqual(
    availability.appointmentTimes.map((slot) => slot.startTime),
    ["09:00", "10:30"],
  );
  assert.deepEqual(availability.methods, ["APPOINTMENT"]);
  assert.equal(JSON.stringify(availability).includes(patients[0].email), false);
  const monthly = await request(
    `/doctors/${doctorId}/monthly-availability?month=${dateText.slice(0, 7)}`,
    { headers: headers[0] },
  );
  assert.deepEqual(
    monthly.days.find((day) => day.date === dateText).appointmentTimes,
    availability.appointmentTimes,
  );

  const todayText = getBusinessDateText();
  const today = new Date(`${todayText}T00:00:00.000Z`);
  await prisma.doctorSchedule.create({
    data: {
      doctorId,
      dayOfWeek: dayNames[today.getUTCDay()],
      startTime: "00:00",
      endTime: "00:30",
      patientBookingOpensAt: "00:00",
      bookingMethod: "APPOINTMENT",
      slotDurationMinutes: 30,
      maxPatients: 3,
      effectiveFrom: today,
      effectiveUntil: today,
      createdById: doctor.userId,
    },
  });

  const book = (headersForPatient, startTime) => request("/patient/appointments", {
    method: "POST",
    headers: headersForPatient,
    body: JSON.stringify({
      doctorId,
      appointmentDate: dateText,
      bookingPath: "APPOINTMENT",
      startTime,
      reasonForVisit: "Focused appointment slot check",
    }),
  });
  const elapsedError = await expectRejection(request("/patient/appointments", {
    method: "POST",
    headers: headers[1],
    body: JSON.stringify({
      doctorId,
      appointmentDate: todayText,
      bookingPath: "APPOINTMENT",
      startTime: "00:00",
      reasonForVisit: "Elapsed appointment slot check",
    }),
  }));
  assert.ok([400, 409].includes(elapsedError?.status));
  for (const startTime of ["09:01", "11:00", "09:30", "10:00"]) {
    const error = await expectRejection(book(headers[1], startTime));
    assert.equal(error?.status, 409, `${startTime} must be rejected`);
  }
  const accepted = await book(headers[1], "09:00");
  assert.equal(accepted.appointment.status, "PENDING");
  assert.equal(accepted.appointment.endTime, "09:30");
  const secretary = await prisma.user.findUniqueOrThrow({
    where: { email: emails.secretaryEmail },
  });
  assert.equal(
    await prisma.notification.count({
      where: {
        userId: secretary.id,
        appointmentId: accepted.appointment.id,
        title: "New appointment request",
      },
    }),
    1,
  );
  assert.equal((await expectRejection(book(headers[2], "09:00")))?.status, 409);
  const refreshed = await request(
    `/doctors/${doctorId}/availability?date=${dateText}`,
    { headers: headers[0] },
  );
  assert.deepEqual(
    refreshed.appointmentTimes.map((slot) => slot.startTime),
    ["10:30"],
  );
  const concurrent = await Promise.allSettled([
    book(headers[1], "10:30"),
    book(headers[2], "10:30"),
  ]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(concurrent.filter((result) => result.status === "rejected").length, 1);
  assert.equal(concurrent.find((result) => result.status === "rejected").reason.status, 409);
  assert.equal(
    await prisma.appointment.count({
      where: { doctorId, appointmentDate: future, startTime: "10:30" },
    }),
    1,
  );
  assert.deepEqual(
    await prisma.appointment.findUniqueOrThrow({ where: { id: legacy.id } }).then(
      ({ startTime, endTime }) => ({ startTime, endTime }),
    ),
    { startTime: "10:10", endTime: "10:20" },
  );
  console.log("Appointment slot integrity flow passed.");
}

try {
  await main();
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (doctorId) {
    await prisma.scheduleException.deleteMany({ where: { doctorId } });
  }
  await cleanUpFixtures({ prefix, createdUserIds, doctorId });
}

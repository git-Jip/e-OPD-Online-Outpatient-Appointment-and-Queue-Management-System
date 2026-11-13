import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { mock } from "node:test";

process.env.STORAGE_DRIVER = "local";
const [{ app }, { prisma }, { ensureSystemRoles }, { removePriorityDocument }] = await Promise.all([
  import("../../src/app.js"), import("../../src/config/prisma.js"),
  import("../../src/services/roleService.js"), import("../../src/services/priorityDocumentStorageService.js"),
]);
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
mock.timers.enable({ apis: ["Date"], now: new Date("2098-04-14T04:00:00Z") });
const today = "2098-04-14";
const tomorrow = "2098-04-15";
const password = "ConcernFixture123!";
let server;
const files = [];

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const passwordHash = await hash(password, 4);
  const createUser = (role, label, profile) => prisma.user.create({
    data: { roleId: roles[role], email: `concern-${label}@example.invalid`,
      passwordHash, termsAcceptedAt: new Date(), termsVersion: "1.0", ...profile },
    include: { doctor: true, patient: true },
  });
  const doctors = [];
  const secretaries = [];
  for (let index = 0; index < 2; index++) {
    const doctor = await createUser("DOCTOR", `doctor-${index}`, { doctor: { create: {
      firstName: "Concern", lastName: `Doctor ${index}`, contactNumber: `0999000000${index}`,
      licenseNumber: `CONCERN-${index}`, specialization: "General Medicine",
    } } });
    doctors.push(doctor);
    secretaries.push(await createUser("DOCTOR_SECRETARY", `secretary-${index}`, { doctorSecretary: { create: {
      assignedDoctorId: doctor.doctor.id, firstName: "Concern", lastName: `Secretary ${index}`,
      employeeNumber: `CONCERN-SEC-${index}`, contactNumber: `0999000001${index}`,
    } } }));
  }
  const patients = [];
  for (let index = 0; index < 7; index++) patients.push(await createUser("PATIENT", `patient-${index}`, { patient: { create: {
    firstName: "Concern", lastName: `Patient ${index}`, contactNumber: `0999000002${index}`,
    dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional test address",
  } } }));
  const weekdays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  for (const [date, method, startTime, endTime] of [
    [today, "SCHEDULE", "00:00", "23:59"], [tomorrow, "APPOINTMENT", "08:00", "12:00"],
  ]) await prisma.doctorSchedule.create({ data: {
    doctorId: doctors[0].doctor.id, createdById: doctors[0].id,
    dayOfWeek: weekdays[new Date(date).getUTCDay()], effectiveFrom: new Date(date), effectiveUntil: new Date(date),
    bookingMethod: method, startTime, endTime, slotDurationMinutes: 30, patientBookingOpensAt: "00:00", maxPatients: 100,
  } });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, { token, method = "GET", body } = {}) {
    const multipart = body instanceof FormData;
    const response = await fetch(origin + path, {
      method, headers: {
        ...(!multipart ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }, body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  async function login(user) {
    const response = await request("/auth/login", { method: "POST", body: { email: user.email, password } });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    return response.body.accessToken;
  }
  const [secretaryA, secretaryB, doctorToken, ...patientTokens] = await Promise.all([
    ...secretaries.map(login), login(doctors[0]), ...patients.map(login),
  ]);
  const managed = "/doctor/managed-concerns";
  const available = `/patient/doctors/${doctors[0].doctor.id}/concerns`;
  const create = (token, label, extra = {}) => request(managed, { token, method: "POST", body: { label, ...extra } });
  const a = await create(secretaryA, "  Pain  ", { doctorId: doctors[1].doctor.id });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  let pain = a.body.concern;
  assert.equal(pain.label, "Pain");
  assert.equal((await create(secretaryA, "pain")).status, 409);
  assert.equal((await create(secretaryA, "Other   concern")).status, 400);
  assert.equal((await create(secretaryA, " ")).status, 400);
  assert.equal((await create(secretaryA, "x".repeat(101))).status, 400);
  assert.equal((await create(secretaryB, "Pain")).status, 201);
  const cough = (await create(secretaryA, "Cough")).body.concern;
  const beforeEdit = [pain, cough];
  assert.equal((await request(managed, { token: doctorToken })).status, 403);
  assert.equal((await request(managed, { token: patientTokens[0] })).status, 403);
  assert.equal((await request(`${managed}/${pain.id}`, { token: secretaryB, method: "PUT", body: { label: "Changed" } })).status, 404);
  assert.equal((await request(`${managed}/${pain.id}`, { token: secretaryB, method: "DELETE" })).status, 404);
  assert.deepEqual((await request(available, { token: patientTokens[0] })).body.concerns, [cough, pain]);
  assert.equal((await request(available, { token: doctorToken })).status, 403);
  const details = { doctorId: doctors[0].doctor.id, appointmentDate: tomorrow, bookingPath: "APPOINTMENT", startTime: "08:00" };
  const selections = (options) => options.map(({ id, updatedAt }) => ({ id, updatedAt }));
  const book = (patientIndex, body) => request("/patient/appointments", { token: patientTokens[patientIndex], method: "POST", body: { ...details, ...body } });
  const booked = await book(0, { concernSelections: selections(beforeEdit), otherConcern: "Dizziness" });
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.equal(booked.body.appointment.reasonForVisit, "Cough; Pain; Other concern: Dizziness");
  const shortLabel = await book(1, { startTime: "08:30", concernSelections: selections([pain]) });
  assert.equal(shortLabel.status, 201, JSON.stringify(shortLabel.body));
  assert.equal(shortLabel.body.appointment.reasonForVisit, "Pain");
  for (const body of [
    { concernSelections: [] }, { concernSelections: [], otherConcern: "  " },
    { concernSelections: selections([pain]), otherConcern: "  " },
    { concernSelections: "invalid-json" }, { concernSelections: selections([pain, pain]) },
    { concernSelections: selections([pain]), reasonForVisit: "Legacy text" },
  ]) assert.equal((await book(2, { startTime: "09:00", ...body })).status, 400);
  const foreign = (await request(managed, { token: secretaryB })).body.concerns[0];
  assert.equal((await book(2, { startTime: "09:00", concernSelections: selections([foreign]) })).status, 409);
  const oldPain = pain;
  const edit = await request(`${managed}/${pain.id}`, { token: secretaryA, method: "PUT", body: { label: "Ache" } });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  pain = edit.body.concern;
  assert.notEqual(pain.updatedAt, oldPain.updatedAt, "A rename advances the revision even under a fixed test clock.");
  const stale = await book(2, { startTime: "09:00", concernSelections: selections([oldPain]) });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.details.code, "CONCERN_OPTIONS_CHANGED");
  assert.equal((await request(`${managed}/${cough.id}`, { token: secretaryA, method: "DELETE" })).status, 200);
  assert.equal((await book(2, { startTime: "09:00", concernSelections: selections([cough]) })).status, 409);
  assert.equal((await create(secretaryA, "Cough")).status, 201);
  const overflow = await book(2, { startTime: "09:00", concernSelections: selections([pain]), otherConcern: "x".repeat(499) });
  assert.equal(overflow.status, 400);
  const legacy = await book(2, { startTime: "09:00", reasonForVisit: "Existing free text" });
  assert.equal(legacy.status, 201, JSON.stringify(legacy.body));
  assert.equal(legacy.body.appointment.reasonForVisit, "Existing free text");
  const otherOnly = await book(3, { startTime: "09:30", concernSelections: [], otherConcern: "A" });
  assert.equal(otherOnly.status, 201, JSON.stringify(otherOnly.body));
  assert.equal(otherOnly.body.appointment.reasonForVisit, "Other concern: A");

  const form = new FormData();
  for (const [name, value] of Object.entries({
    doctorId: doctors[0].doctor.id, appointmentDate: today, bookingPath: "SCHEDULE",
    concernSelections: JSON.stringify(selections([pain])), priorityCategory: "PREGNANT",
  })) form.append(name, value);
  form.append("priorityId", new Blob([Buffer.from("%PDF-1.4\nFictional priority proof.")], { type: "application/pdf" }), "fictional-priority.pdf");
  const clinicBooking = await request("/patient/appointments", { token: patientTokens[4], method: "POST", body: form });
  assert.equal(clinicBooking.status, 201, JSON.stringify(clinicBooking.body));
  assert.ok(clinicBooking.body.appointment.queue);
  assert.equal(clinicBooking.body.appointment.reasonForVisit, "Ache");
  const claim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: clinicBooking.body.appointment.id } });
  files.push(claim.documentStoragePath);
  assert.equal(claim.documentFileName, "fictional-priority.pdf");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: booked.body.appointment.id } })).reasonForVisit,
    "Cough; Pain; Other concern: Dizziness");
  const audits = await prisma.auditTrail.findMany({ where: { entityType: "DOCTOR_CONCERN", entityId: oldPain.id } });
  assert.deepEqual(audits.map(({ action }) => action).sort(), ["DOCTOR_CONCERN_CREATED", "DOCTOR_CONCERN_UPDATED"]);
  console.log("Concern catalog scope, lifecycle, revisions, historical snapshots, legacy requests, both booking methods, and multipart priority upload passed.");
} finally {
  for (const file of files) await removePriorityDocument(file);
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}

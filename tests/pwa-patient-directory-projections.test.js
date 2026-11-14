import assert from "node:assert/strict";
import { test } from "node:test";
import { ingestResponse, localRead, projectCommand } from "../client/src/services/pwaOffline/projections.js";
import { canCacheRequest } from "../client/src/services/pwaOffline/policy.js";

const doctor = { id: "doctor", name: "Clinic doctor" };
const previous = { id: "counter", name: "Previous patient name", contactNumber: "09123456789", email: "previous@example.test" };
const current = { id: "online", name: "Current patient name", contactNumber: "09987654321", hasOnlineAccount: true, linkedPatientIds: ["online", "counter"], appointmentCount: 2 };
const visit = { id: "previous-visit", patient: previous, doctor, appointmentDate: "2026-11-03", startTime: "08:00", status: "COMPLETED", diagnosis: "Previous diagnosis" };
const read = (saved, params = {}, url = "/staff/patients") => localRead(saved, { url, params });

test("offline patient information opens from either booking path with verified aliases and scoped history", () => {
  for (const role of ["DOCTOR", "DOCTOR_SECRETARY"]) {
    for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
      const saved = { user: { role }, grant: { doctorId: doctor.id }, doctors: [doctor] };
      const patient = { ...current, dateOfBirth: "1990-01-01", addressLine: "Saved patient address", archive: { archivedAt: "2026-11-01" } };
      ingestResponse(saved, { url: "/doctor/patients" }, { patients: [patient] });
      const active = { ...visit, id: "active", appointmentDate: "2026-11-04", bookingPath, status: "IN_CONSULTATION" };
      ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [active, visit,
        { ...visit, id: "foreign", doctor: { id: "other-doctor" }, diagnosis: "Private foreign history" },
      ] });
      const config = { method: "get", url: "/doctor/appointments/active/patient" };
      assert.equal(canCacheRequest(config, saved.user), true);
      const result = localRead(saved, config);
      assert.equal(result.patient.id, current.id);
      assert.equal(result.patient.dateOfBirth, patient.dateOfBirth);
      assert.equal(result.patient.addressLine, patient.addressLine);
      assert.equal(result.patient.latestAppointment.id, active.id);
      assert.deepEqual(result.patient.visitHistory.map(row => row.id), [visit.id]);
      assert.equal(JSON.stringify(result).includes("Private foreign history"), false);
      assert.equal(saved.entities.appointments.active.patient.id, previous.id);
      assert.throws(() => localRead(saved, { url: "/doctor/appointments/foreign/patient" }), /unavailable on this device/);
      assert.throws(() => localRead(saved, { url: "/doctor/appointments/missing/patient" }), /unavailable on this device/);
    }
  }
  for (const role of ["PATIENT", "OPD_STAFF", "ADMIN"]) {
    assert.equal(canCacheRequest({ method: "get", url: "/doctor/appointments/active/patient" }, { role }), false);
  }
});

test("offline first-visit information supports empty history and requires saved personal details", () => {
  const saved = { user: { role: "DOCTOR" }, grant: { doctorId: doctor.id }, doctors: [doctor] };
  const firstVisit = { ...visit, id: "first-visit", status: "IN_CONSULTATION", diagnosis: null };
  ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [firstVisit] });
  const config = { url: "/doctor/appointments/first-visit/patient" };
  assert.throws(() => localRead(saved, config), /Reconnect to load it/);
  ingestResponse(saved, { url: "/doctor/patients" }, { patients: [{ ...previous, dateOfBirth: "1990-01-01" }] });
  assert.deepEqual(localRead(saved, config).patient.visitHistory, []);
  assert.equal(localRead(saved, config).patient.latestAppointment.id, firstVisit.id);
});

test("verified linked records stay one offline directory row in either ingestion order", () => {
  for (const appointmentsFirst of [false, true]) {
    const saved = { user: { role: "OPD_STAFF" } };
    const directory = () => ingestResponse(saved, { url: "/staff/patients" }, { patients: [current,
      { ...previous, linkedPatientIds: [previous.id] }, { id: "unverified", name: current.name },
    ] });
    const appointments = () => ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [visit] });
    if (appointmentsFirst) { appointments(); directory(); } else { directory(); appointments(); }

    const before = structuredClone(saved.entities);
    const result = read(saved, { pageSize: 1 });
    assert.equal(result.pageInfo.total, 2, "Only verified aliases are hidden before pagination.");
    assert.deepEqual(read(saved).patients.map(row => row.id).sort(), ["online", "unverified"]);
    assert.deepEqual(read(saved, { doctorId: doctor.id }).patients.map(row => row.id), ["online"]);
    assert.deepEqual(read(saved, { doctorId: "unrelated-doctor" }).patients, []);
    assert.deepEqual(saved.entities, before, "Directory reads preserve clinical records and replay identities.");
    assert.equal(saved.entities.appointments[visit.id].patient.id, previous.id);
  }
});

test("offline canonical search includes linked identity fields without searching clinical text", () => {
  const saved = { user: { role: "OPD_STAFF" } };
  ingestResponse(saved, { url: "/staff/patients" }, { patients: [current] });
  ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [visit] });
  for (const search of ["Previous patient", "09123456789", "+639123456789", "Current patient"]) {
    assert.deepEqual(read(saved, { search }).patients.map(row => row.id), [current.id]);
  }
  assert.deepEqual(read(saved, { search: "previous@example.test" }).patients.map(row => row.id), [current.id]);
  assert.deepEqual(read(saved, { search: "previous@example.test" }, "/doctor/walk-in-patients").patients, []);
  assert.deepEqual(read(saved, { search: visit.diagnosis }).patients, []);
});

test("linked identity metadata supports old-contact search without cached counter appointments", () => {
  const saved = { user: { role: "OPD_STAFF" } };
  ingestResponse(saved, { url: "/staff/patients" }, { patients: [{ ...current,
    linkedPatientIdentities: [{ id: previous.id, firstName: "Previous", lastName: "Identity", contactNumber: previous.contactNumber, contactNumberNormalized: "+639123456789" }],
  }] });
  for (const search of ["Previous Identity", "09123456789", "+639123456789"]) {
    assert.deepEqual(read(saved, { search }).patients.map(row => row.id), [current.id]);
  }
  assert.deepEqual(Object.keys(saved.entities.patients), [current.id]);
  assert.deepEqual(saved.entities.appointments, {});
});

test("offline canonical history combines linked completed visits once and respects doctor scope", () => {
  const saved = { user: { role: "DOCTOR_SECRETARY" }, grant: { doctorId: doctor.id } };
  const { patient: _patient, ...previousHistory } = visit;
  ingestResponse(saved, { url: "/doctor/patients" }, { patients: [{ ...current, visitHistory: [previousHistory], latestAppointment: previousHistory }] });
  const newVisit = { ...visit, id: "current-visit", patient: { id: current.id, name: current.name }, appointmentDate: "2026-11-04", diagnosis: "Current diagnosis" };
  ingestResponse(saved, { url: "/doctor/appointments" }, { appointments: [visit, newVisit,
    { ...visit, id: "other-clinic", doctor: { id: "another-doctor" } },
    { ...visit, id: "pending-visit", appointmentDate: "2026-11-05", status: "CONFIRMED" },
  ] });
  const [row] = read(saved, { records: "COMPLETED" }, "/doctor/patients").patients;
  assert.equal(row.id, current.id);
  assert.deepEqual(row.visitHistory.map(item => item.id), [newVisit.id, visit.id]);
  assert.equal(row.appointmentCount, 2);
  assert.equal(row.latestAppointment.id, newVisit.id);
  assert.equal(row.contactNumber, current.contactNumber);
  assert.equal(saved.entities.appointments[visit.id].patient.id, previous.id);
});

test("offline daily visit checks cover verified aliases without rewriting clinical IDs or requests", context => {
  context.mock.timers.enable({ apis: ["Date"], now: new Date("2026-11-04T00:00:00Z") });
  for (const selectedId of [current.id, previous.id]) {
    const saved = { user: { role: "OPD_STAFF" }, doctors: [{ ...doctor, isAcceptingAppointments: true, schedules:
      ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map(dayOfWeek => ({
        dayOfWeek, startTime: "11:00", endTime: "12:00", slotDurationMinutes: 30, bookingMethod: "APPOINTMENT", effectiveFrom: "2020-01-01", isActive: true,
      })) }],
    };
    ingestResponse(saved, { url: "/staff/patients" }, { patients: [current, previous] });
    const earlier = { ...visit, patient: selectedId === current.id ? previous : current, appointmentDate: "2026-11-05", bookingPath: "SCHEDULE" };
    ingestResponse(saved, { url: "/staff/appointments" }, { appointments: [earlier] });
    const config = { url: "/staff/walk-ins", data: {
      doctorId: doctor.id, existingPatientId: selectedId, appointmentDate: earlier.appointmentDate, bookingPath: "APPOINTMENT", startTime: "11:00", endTime: "11:30",
    } };
    const request = structuredClone(config), before = structuredClone(saved.entities);
    assert.throws(() => projectCommand(saved, config, "walkIn", { localIds: {}, createdAt: new Date().toISOString() }), /already have a visit on this date/);
    assert.deepEqual(saved.entities, before);
    assert.deepEqual(config, request);

    saved.entities.appointments[earlier.id].status = "CANCELLED";
    const result = projectCommand(saved, config, "walkIn", { localIds: {}, createdAt: new Date().toISOString() });
    assert.equal(saved.entities.appointments[result.data.appointmentId].patient.id, selectedId);
    assert.equal(saved.entities.appointments[earlier.id].patient.id, earlier.patient.id);
    assert.deepEqual(config, request);
  }
});

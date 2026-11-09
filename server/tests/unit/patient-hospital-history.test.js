import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { getPatientHospitalHistory, syncCompletedPatientHistory } =
  await import("../../src/services/patientHospitalHistoryService.js");
const { loadPatientDirectoryRecords } = await import("../../src/services/patientDirectoryRecordsService.js");
const { updatePatientProfileSchema } = await import("../../src/common/validators/patientSchemas.js");

function patient(id, overrides = {}) {
  return { id, userId: `user-${id}`, firstName: "Test", lastName: "Patient",
    isExistingHospitalPatient: false, lastHospitalVisitDate: null, previousHospitalDoctor: null,
    appointments: [], _count: { appointments: 0 }, ...overrides };
}
function visit(id, patientId, date, doctorName, overrides = {}) {
  return { id, patientId, appointmentDate: new Date(date), startTime: "09:00",
    status: "COMPLETED", doctor: { firstName: doctorName, lastName: "Doctor", middleName: null, suffix: null },
    ...overrides };
}
function store(patients, visits, connections = []) {
  const rows = new Map(patients.map(row => [row.id, structuredClone(row)]));
  const owners = new Map(connections.map(([record, owner]) => [record, owner]));
  const writes = [];
  const ordered = values => [...values].sort((a, b) =>
    b.appointmentDate - a.appointmentDate || b.startTime.localeCompare(a.startTime) || b.id.localeCompare(a.id));
  return {
    rows, writes,
    appointment: {
      async findFirst({ where }) {
        assert.equal(where.status, "COMPLETED");
        const targetId = where.OR[0].patientId;
        assert.deepEqual(where.OR[1], {
          patient: { verifiedAccountAccess: { is: { user: { patient: { is: { id: targetId } } } } } },
        });
        return ordered(visits.filter(row => row.status === where.status &&
          (row.patientId === targetId || owners.get(row.patientId) === targetId)))[0] ?? null;
      },
      async findMany({ where }) {
        return ordered(visits.filter(row => row.status === where.status && where.patientId.in.includes(row.patientId)));
      },
    },
    patient: {
      async update({ where, data }) { writes.push(where.id); Object.assign(rows.get(where.id), data); },
      async findMany({ where }) { return where.id.in.map(id => rows.get(id)); },
    },
    patientRecordAccess: {
      async findUnique({ where }) {
        return owners.has(where.patientId) ? { user: { patient: { id: owners.get(where.patientId) } } } : null;
      },
      async findMany({ where }) {
        return connections.filter(([, owner]) => where.userId.in.includes(rows.get(owner).userId))
          .map(([record, owner]) => ({ patientId: record, userId: rows.get(owner).userId }));
      },
    },
  };
}

test("the first completed visit changes a new patient and fills the doctor and actual visit date", async () => {
  const database = store([patient("new")], [visit("one", "new", "2026-11-04", "Jeff", {
    doctor: { firstName: "Jeff", middleName: "Ortega", lastName: "Lagan", suffix: "Jr." },
    completedAt: new Date("2026-11-05T00:30:00Z"),
  })]);
  await syncCompletedPatientHistory(database, "new");
  const saved = database.rows.get("new");
  assert.equal(saved.isExistingHospitalPatient, true);
  assert.equal(saved.lastHospitalVisitDate.toISOString().slice(0, 10), "2026-11-04");
  assert.equal(saved.previousHospitalDoctor, "Jeff Ortega Lagan Jr.");
});

test("unfinished and cancelled visits leave a new patient unchanged", async () => {
  for (const status of ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION", "CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"]) {
    const original = patient("new");
    const database = store([original], [visit("not-finished", "new", "2026-11-09", "Ignored", {status})]);
    await syncCompletedPatientHistory(database, "new");
    assert.deepEqual(database.rows.get("new"), original, status);
    assert.deepEqual(database.writes, [], status);
  }
});

test("latest visit date and time win even when an older consultation is finished later", async () => {
  const database = store([patient("new")], [
    visit("old", "new", "2026-11-03", "Old", {completedAt: new Date("2026-11-10")}),
    visit("morning", "new", "2026-11-04", "Morning"),
    visit("afternoon", "new", "2026-11-04", "Latest", {startTime:"14:00"}),
    visit("pending", "new", "2026-11-09", "Future", {status:"CONFIRMED"}),
  ]);
  await syncCompletedPatientHistory(database, "new");
  assert.equal(database.rows.get("new").previousHospitalDoctor, "Latest Doctor");
  assert.equal(database.rows.get("new").lastHospitalVisitDate.toISOString().slice(0, 10), "2026-11-04");
});

test("verified records contribute history without copying an account's later visits into its counter record", async () => {
  const database = store([patient("online"), patient("counter")], [
    visit("counter-visit", "counter", "2026-11-03", "Counter"),
    visit("online-visit", "online", "2026-11-04", "Current"),
  ], [["counter", "online"]]);
  await syncCompletedPatientHistory(database, "counter");
  assert.equal(database.rows.get("counter").previousHospitalDoctor, "Counter Doctor");
  assert.equal(database.rows.get("online").previousHospitalDoctor, "Current Doctor");
  assert.deepEqual(database.writes, ["counter", "online"]);
});

test("a matching identity or pending connection never makes another patient's history accessible", async () => {
  const database = store([patient("online"), patient("unverified")], [
    visit("private", "unverified", "2026-11-04", "Private"),
  ]);
  assert.equal(await getPatientHospitalHistory("online", database), null);
  await syncCompletedPatientHistory(database, "online");
  assert.deepEqual(database.writes, []);
});

test("directories correct older completed records and preserve declared history when no completed visit exists", async () => {
  const declared = patient("declared", {isExistingHospitalPatient:true,previousHospitalDoctor:"Reported Doctor"});
  const database = store([patient("legacy"), declared], [visit("old", "legacy", "2026-11-04", "Actual")]);
  const directory = await loadPatientDirectoryRecords([...database.rows.values()], {database});
  assert.equal(directory.patients[0].isExistingHospitalPatient, true);
  assert.equal(directory.patients[0].previousHospitalDoctor, "Actual Doctor");
  assert.equal(directory.patients[1].previousHospitalDoctor, "Reported Doctor");
  assert.deepEqual(database.writes, [], "reading the directory must not write patient data");
});

test("a verified combined directory shows its newest completed doctor across connected records", async () => {
  const database = store([patient("online"), patient("counter")], [
    visit("own", "online", "2026-11-03", "Own"),
    visit("counter", "counter", "2026-11-04", "Latest"),
  ], [["counter", "online"]]);
  const directory = await loadPatientDirectoryRecords([database.rows.get("online")], {database});
  assert.equal(directory.patients.length, 1);
  assert.equal(directory.patients[0].isExistingHospitalPatient, true);
  assert.equal(directory.patients[0].previousHospitalDoctor, "Latest Doctor");
});

test("the complete legal doctor name fits the widened field and remains valid during profile edits", async () => {
  const longDoctor = { firstName:"A".repeat(100),middleName:"B".repeat(100),lastName:"C".repeat(100),suffix:"D".repeat(20) };
  const database = store([patient("new")], [visit("long", "new", "2026-11-04", "Unused", {doctor:longDoctor})]);
  const history = await getPatientHospitalHistory("new", database);
  assert.equal(history.previousHospitalDoctor.length, 323);
  assert.equal(updatePatientProfileSchema.safeParse({ firstName:"Maria",lastName:"Santos",
    contactNumber:"09123456789",addressLine:"Test address",dateOfBirth:"1990-01-01",...history,
  }).success, true);
});

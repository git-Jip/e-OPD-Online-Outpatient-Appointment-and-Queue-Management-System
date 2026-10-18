import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { searchPatients } from "../../src/services/staffService.js";
import { listDoctorPatients } from "../../src/services/doctorModuleService.js";
import { listManagedUsers } from "../../src/services/adminService.js";
import { listPatientPayments } from "../../src/services/paymentService.js";
import { seedPersonnel, cleanUpFixtures } from "./support/patient-directory-archive-fixtures.js";

test("staff, doctor, administrator, and patient payment pages reach older records", async () => {
  const stamp = Date.now().toString().slice(-7);
  const prefix = `paging.${stamp}.`;
  const personnel = await seedPersonnel({
    stamp,
    password: "PagingTest123!",
    doctorEmail: `${prefix}doctor@example.test`,
    staffEmail: `${prefix}staff@example.test`,
    secretaryEmail: `${prefix}secretary@example.test`,
    adminEmail: `${prefix}admin@example.test`,
  });
  const createdUserIds = [...personnel.createdUserIds];
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const people = Array.from({ length: 211 }, (_, index) => ({
    userId: randomUUID(),
    patientId: randomUUID(),
    index,
  }));
  try {
    createdUserIds.push(...people.map((person) => person.userId));
    await prisma.user.createMany({
      data: people.map(({ userId, index }) => ({
        id: userId,
        email: `${prefix}${index}@example.test`,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
      })),
    });
    await prisma.patient.createMany({
      data: people.map(({ userId, patientId, index }) => ({
        id: patientId,
        userId,
        firstName: "Paging",
        lastName: "SameName",
        contactNumber: `0917${String(index).padStart(7, "0")}`,
        addressLine: "Test address",
        dateOfBirth: new Date("1980-01-01T00:00:00Z"),
      })),
    });
    const appointments = people.map(({ patientId }) => ({
      id: randomUUID(),
      patientId,
      doctorId: personnel.doctorId,
      bookedById: personnel.createdUserIds[0],
      appointmentDate: new Date("2025-01-01T00:00:00Z"),
      startTime: "09:00",
      endTime: "09:30",
      source: "ONLINE",
      status: "COMPLETED",
    }));
    const billingAppointments = Array.from({ length: 123 }, (_, index) => ({
      ...appointments[0],
      id: randomUUID(),
      appointmentDate: new Date(Date.UTC(2025, 0, index + 2)),
    }));
    await prisma.appointment.createMany({ data: [...appointments, ...billingAppointments] });
    await prisma.paymentRecord.createMany({
      data: billingAppointments.map(({ id }, index) => ({
        id: randomUUID(),
        appointmentId: id,
        subtotal: 100,
        amountDue: 100,
        amountPaid: index < 111 ? 0 : 100,
        method: "CASH",
        status: index < 111 ? "UNPAID" : "VERIFIED",
        isPosted: true,
        verifiedAt: index < 111 ? null : new Date("2025-05-01T00:00:00Z"),
      })),
    });

    async function collect(cursorPage) {
      const found = [];
      let cursor;
      do {
        const result = await cursorPage(cursor);
        found.push(...result.patients.map((patient) => patient.id));
        cursor = result.pageInfo.nextCursor;
      } while (cursor);
      return found;
    }
    const staffIds = await collect((cursor) => searchPatients(prefix, "ACTIVE", { pageSize: 10, cursor }));
    assert.equal(new Set(staffIds).size, 211);
    const doctorIds = await collect((cursor) => listDoctorPatients(personnel.createdUserIds[0], {
      search: prefix,
      records: "COMPLETED",
      pageSize: 10,
      cursor,
    }));
    assert.equal(new Set(doctorIds).size, 211);

    const managedIds = [];
    for (let page = 1; ; page += 1) {
      const result = await listManagedUsers({ search: prefix, page, pageSize: 10 });
      managedIds.push(...result.users.map((user) => user.id));
      if (page >= result.pageInfo.pageCount) break;
    }
    assert.equal(new Set(managedIds).size, 215);

    const currentIds = [];
    for (let page = 1; ; page += 1) {
      const result = await listPatientPayments(people[0].userId, { view: "CURRENT", page, pageSize: 10 });
      if (page === 1) {
        assert.equal(result.counts.current, 111);
        assert.equal(result.counts.history, 12);
        assert.equal(result.summary.balance, 11100);
      }
      currentIds.push(...result.payments.map((payment) => payment.id));
      if (page >= result.pageInfo.pageCount) break;
    }
    assert.equal(new Set(currentIds).size, 111);
    const history = await listPatientPayments(people[0].userId, { view: "HISTORY", page: 2, pageSize: 10 });
    assert.equal(history.payments.length, 2);
  } finally {
    await cleanUpFixtures({ prefix, createdUserIds, doctorId: personnel.doctorId });
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "../../src/config/prisma.js";
import { listPatientPayments } from "../../src/services/paymentService.js";
import { seedPersonnel, cleanUpFixtures } from "./support/patient-directory-archive-fixtures.js";

test("patient history filters apply before pagination and retain patient ownership", async (t) => {
  const stamp = Date.now().toString().slice(-7);
  const prefix = `history.filters.${stamp}.`;
  const personnel = await seedPersonnel({
    stamp, password: "HistoryTest123!",
    doctorEmail: `${prefix}doctor@example.test`, staffEmail: `${prefix}staff@example.test`,
    secretaryEmail: `${prefix}secretary@example.test`, adminEmail: `${prefix}admin@example.test`,
  });
  const createdUserIds = [...personnel.createdUserIds];
  try {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
    const patients = [];
    for (let index = 0; index < 2; index += 1) {
      const user = await prisma.user.create({ data: {
        email: `${prefix}patient${index}@example.test`, roleId: role.id,
        termsAcceptedAt: new Date(), termsVersion: "1.0",
        patient: { create: {
          firstName: "History", lastName: "Fixture", contactNumber: `0918${stamp}`,
          addressLine: "Test address", dateOfBirth: new Date("1990-01-01T00:00:00Z"),
        } },
      }, include: { patient: true } });
      patients.push(user);
      createdUserIds.push(user.id);
    }

    let appointmentNumber = 0;
    async function payment({ type = "MEDICAL_REQUEST", patient = patients[0], ...overrides } = {}) {
      const link = type === "MEDICAL_REQUEST" ? {
        medicalRequest: { create: {
          patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Test receipt",
        } },
      } : {
        appointment: { create: {
          patientId: patient.patient.id, doctorId: personnel.doctorId,
          bookedById: personnel.createdUserIds[0], bookingPath: type,
          appointmentDate: new Date(Date.UTC(2026, 9, ++appointmentNumber)), startTime: "09:00", endTime: "09:30",
          source: "ONLINE", status: "COMPLETED",
        } },
      };
      return prisma.paymentRecord.create({ data: {
        ...link, subtotal: 100, amountDue: 100, amountPaid: 100, method: "E_WALLET",
        status: "VERIFIED", isPosted: true,
        paidAt: new Date("2026-10-01T00:00:00+08:00"),
        verifiedAt: new Date("2026-10-03T12:00:00+08:00"), ...overrides,
      } });
    }
    const matchingIds = [];
    for (let index = 0; index < 12; index += 1) matchingIds.push((await payment()).id);
    await payment({ type: "APPOINTMENT", method: "CASH", paidAt: new Date("2026-09-30T23:59:59.999+08:00") });
    await payment({ type: "SCHEDULE", method: "CASH" });
    await payment({ type: "APPOINTMENT", method: "CARD", paidAt: new Date("2026-10-01T23:59:59.999+08:00") });
    await payment({ type: "APPOINTMENT", method: "ONLINE", paidAt: new Date("2026-10-02T00:00:00+08:00") });
    await payment({ type: "SCHEDULE", method: "FULL_DISCOUNT", amountDue: 0, amountPaid: 0,
      paidAt: null, verifiedAt: new Date("2026-10-01T14:00:00+08:00") });
    matchingIds.push((await payment({ paidAt: null, verifiedAt: new Date("2026-10-01T15:00:00+08:00") })).id);
    await payment({ paidAt: null, verifiedAt: null });
    await payment({ patient: patients[1] });
    await payment({ isPosted: false });
    await payment({ status: "UNPAID", amountPaid: 0, paidAt: null, verifiedAt: null });
    const list = (query = {}) => listPatientPayments(patients[0].id, { page: 1, pageSize: 10, view: "HISTORY", ...query });

    await t.test("combined filters find every match across pages and keep full tab counts", async () => {
      const query = { type: "MEDICAL_REQUEST", method: "E_WALLET", dateFrom: "2026-10-01", dateTo: "2026-10-01" };
      const first = await list(query);
      const second = await list({ ...query, page: 2 });
      assert.equal(first.pageInfo.total, 13);
      assert.equal(first.pageInfo.pageCount, 2);
      assert.equal(first.payments.length, 10);
      assert.equal(second.payments.length, 3);
      assert.deepEqual(new Set([...first.payments, ...second.payments].map(({ id }) => id)), new Set(matchingIds));
      assert.deepEqual(first.counts, { current: 1, history: 19 });
      assert.equal(first.summary.balance, 100);
    });
    await t.test("date range includes both local day boundaries and prefers paid date over verification", async () => {
      assert.equal((await list({ dateFrom: "2026-10-01", dateTo: "2026-10-01" })).pageInfo.total, 16);
      assert.equal((await list({ dateTo: "2026-10-01" })).pageInfo.total, 17);
      assert.equal((await list({ dateFrom: "2026-10-02" })).pageInfo.total, 1);
    });
    await t.test("each transaction type and method narrows history", async () => {
      for (const [type, total] of [["APPOINTMENT", 3], ["SCHEDULE", 2], ["MEDICAL_REQUEST", 14]]) {
        assert.equal((await list({ type })).pageInfo.total, total);
      }
      for (const [method, total] of [["CASH", 2], ["CARD", 1], ["ONLINE", 1], ["FULL_DISCOUNT", 1], ["E_WALLET", 14]]) {
        assert.equal((await list({ method })).pageInfo.total, total);
      }
      assert.equal((await list({ type: "MEDICAL_REQUEST", method: "CASH" })).pageInfo.total, 0);
    });
    await t.test("history controls do not affect the current worklist or legacy response", async () => {
      const current = await list({ view: "CURRENT", method: "CARD", type: "SCHEDULE", dateFrom: "2099-01-01" });
      assert.equal(current.pageInfo.total, 1);
      assert.equal(current.payments[0].status, "UNPAID");
      assert.equal((await list()).pageInfo.total, 19);
      assert.equal((await listPatientPayments(patients[0].id)).length, 20);
    });
  } finally {
    await prisma.medicalRequest.deleteMany({ where: { patient: { userId: { in: createdUserIds } } } });
    await cleanUpFixtures({ prefix, createdUserIds, doctorId: personnel.doctorId });
  }
});

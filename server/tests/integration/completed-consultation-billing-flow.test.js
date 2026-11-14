import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { recordDoctorAppointmentDiagnosis } from "../../src/services/doctorModuleService.js";
import { getPayments } from "../../src/controllers/doctorModuleController.js";
import { recordSecretaryPayment } from "../../src/services/staffOperationsService.js";

// This test owns only the disposable database created by the runner.
assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const tag = randomUUID().slice(0, 8);
const date = new Date(`${getBusinessDateText()}T00:00:00Z`);
async function user(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: { email: `billing-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { doctor: true, patient: true } });
}
try {
  await ensureSystemRoles();
  const doctor = await user("DOCTOR", "doctor", { doctor: { create: { firstName: "Billing", lastName: "Doctor",
    contactNumber: `DOC-${tag}`, licenseNumber: `DOC-${tag}`, specialization: "General Medicine" } } });
  const other = await user("DOCTOR", "other", { doctor: { create: { firstName: "Other", lastName: "Doctor",
    contactNumber: `OTHER-${tag}`, licenseNumber: `OTHER-${tag}`, specialization: "General Medicine" } } });
  const secretary = await user("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: { firstName: "Billing", lastName: "Secretary",
    contactNumber: `SEC-${tag}`, employeeNumber: `SEC-${tag}`, assignedDoctorId: doctor.doctor.id } } });
  const patient = await user("PATIENT", "patient", { patient: { create: { firstName: "Billing", lastName: "Patient",
    contactNumber: `PAT-${tag}`, addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } } });
  const session = await prisma.queueSession.create({ data: { doctorId: doctor.doctor.id, queueDate: date, openedById: secretary.id } });
  let number = 0;
  async function appointment(overrides = {}) {
    number++;
    return prisma.appointment.create({ data: { patientId: patient.patient.id, doctorId: doctor.doctor.id, bookedById: patient.id,
      appointmentDate: date, startTime: `09:${String(number).padStart(2, "0")}`, endTime: "10:00", source: "WALK_IN",
      bookingPath: "SCHEDULE", status: "IN_CONSULTATION", ...overrides,
      ...(!overrides.status ? { queue: { create: { queueSessionId: session.id, patientId: patient.patient.id,
        createdById: secretary.id, queueNumber: number, status: "SERVING" } } } : {}) } });
  }
  const read = async (query = {}) => {
    let result;
    await getPayments({ auth: { userId: secretary.id }, query }, { json: body => { result = body; } });
    return result;
  };
  // A by-appointment fee must not be silently substituted for the schedule fee.
  await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "OPD_CONSULTATION", name: "Booked consultation",
    amount: 400, createdById: doctor.id, updatedById: doctor.id } });
  const unpriced = await appointment();
  await recordDoctorAppointmentDiagnosis(doctor.id, unpriced.id, { diagnosis: "Routine outpatient care", finishConsultation: true });
  const hospitalHistory = await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } });
  assert.equal(hospitalHistory.isExistingHospitalPatient, true);
  assert.equal(hospitalHistory.lastHospitalVisitDate.toISOString().slice(0, 10), date.toISOString().slice(0, 10));
  assert.equal(hospitalHistory.previousHospitalDoctor, "Billing Doctor");
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: unpriced.id } }), 0);
  assert.deepEqual((await read()).unbilledAppointments.map(a => a.id), [unpriced.id]);
  assert.equal((await read()).payments.length, 0);
  const foreign = await appointment({ doctorId: other.doctor.id, status: "COMPLETED" });
  const active = await appointment({ status: "IN_QUEUE" });
  assert.ok(!(await read()).unbilledAppointments.some(a => [foreign.id, active.id].includes(a.id)));
  for (const query of [{ type: "MEDICAL_REQUEST" }, { type: "APPOINTMENT" }, { status: "VERIFIED" }, { date: "2020-01-01" }]) {
    assert.deepEqual((await read(query)).unbilledAppointments, []);
  }
  assert.deepEqual((await read({ type: "SCHEDULE" })).unbilledAppointments.map(a => a.id), [unpriced.id]);
  await recordSecretaryPayment(secretary.id, unpriced.id, { servicePriceRuleId: "", subtotal: 250, totalDiscount: 0,
    amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "", lineItems: [] });
  assert.deepEqual((await read()).unbilledAppointments, []);
  assert.equal((await read()).payments[0].isPosted, true);
  assert.equal((await read()).payments[0].amountDue, 250);

  await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "OPD_SCHEDULE_CONSULTATION", name: "Schedule consultation",
    amount: 300, createdById: doctor.id, updatedById: doctor.id } });
  const priced = await appointment();
  const finishedWithoutDiagnosis = await recordDoctorAppointmentDiagnosis(doctor.id, priced.id, { finishConsultation: true });
  assert.equal(finishedWithoutDiagnosis.diagnosis, null);
  assert.equal(finishedWithoutDiagnosis.queue.status, "COMPLETED");
  const pricedBill = (await read()).payments.find(p => p.appointment?.id === priced.id);
  assert.equal(pricedBill.amountDue, 300);
  assert.equal(pricedBill.isPosted, false);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: priced.id } }), 1);
  assert.deepEqual((await read()).unbilledAppointments, []);

  // Premature saved charges must not put an unfinished consultation into billing.
  const unfinished = [];
  for (const status of ["PENDING", "CONFIRMED", "IN_QUEUE", "IN_CONSULTATION", "CANCELLED", "NO_SHOW"]) {
    for (const bookingPath of ["APPOINTMENT", "SCHEDULE"]) {
      const visit = await appointment({ status, bookingPath });
      const bill = await prisma.paymentRecord.create({ data: { appointmentId: visit.id,
        subtotal: 200, amountDue: 200, method: "CASH", status: "UNPAID" } });
      unfinished.push({ visit, bill });
    }
  }
  // A document is billed separately even when its related visit is unfinished.
  const request = await prisma.medicalRequest.create({ data: { patientId: patient.patient.id,
    doctorId: doctor.doctor.id, appointmentId: unfinished[0].visit.id,
    requestType: "MEDICAL_CERTIFICATE", purpose: "Test document" } });
  const documentBill = await prisma.paymentRecord.create({ data: { medicalRequestId: request.id,
    subtotal: 100, amountDue: 100, method: "CASH" } });
  const hiddenIds = new Set(unfinished.map(row => row.bill.id));
  const allBills = (await read()).payments;
  assert.ok(!allBills.some(bill => hiddenIds.has(bill.id)));
  assert.ok(allBills.some(bill => bill.id === documentBill.id));
  assert.ok(allBills.some(bill => bill.id === pricedBill.id));
  for (const type of ["APPOINTMENT", "SCHEDULE"]) {
    const bills = (await read({ type })).payments;
    assert.ok(!bills.some(bill => hiddenIds.has(bill.id)));
    assert.ok(bills.every(bill => bill.appointment?.status === "COMPLETED"));
  }
  assert.ok((await read({ type: "MEDICAL_REQUEST" })).payments.some(bill => bill.id === documentBill.id));
  // Completing a visit exposes its existing bill once, without rewriting it.
  const pending = unfinished.find(row => row.visit.status === "IN_CONSULTATION" && row.visit.bookingPath === "APPOINTMENT");
  await prisma.queue.create({ data: { appointmentId: pending.visit.id, queueSessionId: session.id,
    patientId: patient.patient.id, createdById: secretary.id, queueNumber: ++number, status: "SERVING" } });
  await recordDoctorAppointmentDiagnosis(doctor.id, pending.visit.id, { diagnosis: "Routine outpatient care", finishConsultation: true });
  const completedBills = (await read()).payments.filter(bill => bill.id === pending.bill.id);
  assert.equal(completedBills.length, 1);
  assert.equal(completedBills[0].appointment.status, "COMPLETED");
  assert.equal(completedBills[0].amountDue, 200);
  assert.equal(await prisma.paymentRecord.count({ where: { id: { in: [...hiddenIds] } } }), unfinished.length);
  console.log("Completed consultation billing passed: unfinished bills excluded, document billing preserved, completion reveals one bill, missing fee and manual posting supported.");
} finally {
  await prisma.$disconnect();
}

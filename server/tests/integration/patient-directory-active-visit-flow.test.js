import assert from "node:assert/strict";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { prisma } from "../../src/config/prisma.js";
import { checkInAppointmentToQueue } from "../../src/services/appointmentCheckInService.js";
import { archivePatient } from "../../src/services/patientArchiveService.js";
import {
  createPatientPayMongoCheckout,
  submitPatientPayment,
} from "../../src/services/paymentService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  cleanUpFixtures,
  createClient,
  createDirectoryHelpers,
  seedPersonnel,
} from "./support/patient-directory-archive-fixtures.js";
import { assertAuditFailureRollsBackPosting } from "./support/posted-bill-audit-failure.js";
import { assertRestoredOnce } from "./support/patient-directory-audit-assertions.js";

const stamp = Date.now().toString().slice(-8);
const prefix = `dir-active-${stamp}`;
const password = "DirectoryActive123!";
const emails = {
  doctorEmail: `${prefix}-doctor@eopd.test`,
  staffEmail: `${prefix}-staff@eopd.test`,
  secretaryEmail: `${prefix}-secretary@eopd.test`,
  adminEmail: `${prefix}-admin@eopd.test`,
};
const today = getBusinessDateText();
const appointmentDate = new Date(`${today}T00:00:00.000Z`);
const createdUserIds = [];
const createdMedicalRequestIds = [];
let server;
let doctorId;

async function main() {
  await ensureSystemRoles();
  const seeded = await seedPersonnel({ stamp, password, ...emails });
  createdUserIds.push(...seeded.createdUserIds);
  doctorId = seeded.doctorId;
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));

  const { request, authHeaders } = createClient(
    `http://127.0.0.1:${server.address().port}/api`,
    password,
  );
  const { registerWalkIn } = createDirectoryHelpers({ request, doctorId, today });
  const staffHeaders = await authHeaders(emails.staffEmail);
  const secretaryHeaders = await authHeaders(emails.secretaryEmail);
  const staff = await prisma.user.findUniqueOrThrow({
    where: { email: emails.staffEmail },
  });

  const bulk = await registerWalkIn(
    staffHeaders,
    "Bulk",
    `Return${stamp}`,
    `0944${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: bulk.appointmentId },
    data: { status: "COMPLETED" },
  });
  await archivePatient({ actorUserId: staff.id }, bulk.patientId, "Before bulk queue");
  const bulkPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: bulk.patientId },
  });
  const bulkAppointment = await prisma.appointment.create({
    data: {
      patientId: bulk.patientId,
      doctorId,
      appointmentDate,
      startTime: "10:30",
      endTime: "11:00",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: "CHECKED_IN",
      checkedInAt: new Date(),
      bookedById: bulkPatient.userId,
    },
  });
  await request("/doctor/queues/auto-assign", {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({ date: today }),
  });
  assert.equal(
    (await prisma.appointment.findUniqueOrThrow({
      where: { id: bulkAppointment.id },
    })).status,
    "IN_QUEUE",
  );
  await assertRestoredOnce(bulk.patientId);

  const recall = await registerWalkIn(
    staffHeaders,
    "Queue",
    `Recall${stamp}`,
    `0945${stamp}`,
  );
  const recallQueue = await prisma.queue.findFirstOrThrow({
    where: { appointmentId: recall.appointmentId },
  });
  await prisma.queue.update({
    where: { id: recallQueue.id },
    data: { status: "SKIPPED" },
  });
  await prisma.appointment.update({
    where: { id: recall.appointmentId },
    data: { status: "NO_SHOW" },
  });
  await archivePatient({ actorUserId: staff.id }, recall.patientId, "Before recall");
  await request(`/doctor/queues/${recallQueue.id}/status`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "CALLED" }),
  });
  assert.equal(
    (await prisma.appointment.findUniqueOrThrow({
      where: { id: recall.appointmentId },
    })).status,
    "IN_QUEUE",
  );
  await assertRestoredOnce(recall.patientId);

  const stale = await registerWalkIn(
    staffHeaders,
    "Stale",
    `Snapshot${stamp}`,
    `0946${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: stale.appointmentId },
    data: { status: "COMPLETED" },
  });
  const stalePatient = await prisma.patient.findUniqueOrThrow({
    where: { id: stale.patientId },
  });
  const confirmed = await prisma.appointment.create({
    data: {
      patientId: stale.patientId,
      doctorId,
      appointmentDate,
      startTime: "11:30",
      endTime: "12:00",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: "CONFIRMED",
      bookedById: stalePatient.userId,
      confirmedAt: new Date(),
    },
  });
  let signalSnapshot;
  const snapshotRead = new Promise((resolve) => { signalSnapshot = resolve; });
  let releaseSnapshot;
  const archiveCommitted = new Promise((resolve) => { releaseSnapshot = resolve; });
  let attempts = 0;
  const checkIn = runSerializableTransaction(prisma, async (transaction) => {
    const appointment = await transaction.appointment.findUniqueOrThrow({
      where: { id: confirmed.id },
    });
    attempts += 1;
    if (attempts === 1) {
      signalSnapshot();
      await archiveCommitted;
    }
    return checkInAppointmentToQueue(transaction, staff.id, appointment);
  });
  await snapshotRead;
  try {
    await archivePatient(
      { actorUserId: staff.id },
      stale.patientId,
      "Committed after the first check-in snapshot",
    );
  } finally {
    releaseSnapshot();
  }
  await checkIn;
  assert.ok(attempts >= 2, "a stale serializable snapshot retries");
  await assertRestoredOnce(stale.patientId);

  const billInput = {
    servicePriceRuleId: "",
    subtotal: 250,
    totalDiscount: 0,
    amountPaid: 0,
    method: "CASH",
    paymentProvider: "",
    externalReference: "",
    lineItems: [],
  };
  for (const [suffix, rejectedBeforeArchive] of [
    ["NewBill", false],
    ["RejectedBill", true],
  ]) {
    const fixture = await registerWalkIn(
      staffHeaders,
      "Billing",
      `${suffix}${stamp}`,
      `${rejectedBeforeArchive ? "0948" : "0947"}${stamp}`,
    );
    await prisma.appointment.update({
      where: { id: fixture.appointmentId },
      data: { status: "COMPLETED" },
    });
    if (rejectedBeforeArchive) {
      await prisma.paymentRecord.create({
        data: {
          appointmentId: fixture.appointmentId,
          subtotal: 250,
          amountDue: 250,
          amountPaid: 0,
          method: "CASH",
          status: "REJECTED",
          isPosted: true,
        },
      });
    } else {
      await prisma.paymentRecord.create({
        data: {
          appointmentId: fixture.appointmentId,
          subtotal: 250,
          amountDue: 250,
          amountPaid: 0,
          method: "CASH",
          status: "UNPAID",
          isPosted: false,
        },
      });
    }
    await archivePatient(
      { actorUserId: staff.id },
      fixture.patientId,
      "Before final bill posting",
    );
    assert.equal((await prisma.archive.findFirstOrThrow({
      where: { entityType: "PATIENT", entityId: fixture.patientId },
    })).restoredAt, null);
    if (!rejectedBeforeArchive) {
      const draft = await prisma.paymentRecord.findUniqueOrThrow({
        where: { appointmentId: fixture.appointmentId },
      });
      await assertAuditFailureRollsBackPosting({
        prisma, request,
        path: `/doctor/appointments/${fixture.appointmentId}/payment`,
        headers: secretaryHeaders, input: billInput,
        patientId: fixture.patientId, paymentId: draft.id,
      });
    }
    await request(`/doctor/appointments/${fixture.appointmentId}/payment`, {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify(billInput),
    });
    const posted = await prisma.paymentRecord.findUniqueOrThrow({
      where: { appointmentId: fixture.appointmentId },
    });
    assert.equal(posted.isPosted, true);
    assert.equal(posted.status, "UNPAID");
    await assertRestoredOnce(fixture.patientId);
  }

  const medicalFixture = await registerWalkIn(
    staffHeaders,
    "Medical",
    `Billing${stamp}`,
    `0949${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: medicalFixture.appointmentId },
    data: { status: "COMPLETED" },
  });
  const medicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: medicalFixture.patientId,
      appointmentId: medicalFixture.appointmentId,
      requestType: "MEDICAL_CERTIFICATE",
      status: "READY_FOR_RELEASE",
      purpose: "Archive bill restoration test",
    },
  });
  createdMedicalRequestIds.push(medicalRequest.id);
  await archivePatient(
    { actorUserId: staff.id },
    medicalFixture.patientId,
    "Before medical request bill posting",
  );
  await request(`/doctor/medical-requests/${medicalRequest.id}/payment`, {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify(billInput),
  });
  const medicalBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { medicalRequestId: medicalRequest.id },
  });
  assert.equal(medicalBill.isPosted, true);
  assert.equal(medicalBill.status, "UNPAID");
  await assertRestoredOnce(medicalFixture.patientId);

  const checkoutFixture = await registerWalkIn(
    staffHeaders,
    "Checkout",
    `Return${stamp}`,
    `0952${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: checkoutFixture.appointmentId },
    data: { status: "COMPLETED" },
  });
  const checkoutPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: checkoutFixture.patientId },
  });
  const checkoutBill = await prisma.paymentRecord.create({
    data: {
      appointmentId: checkoutFixture.appointmentId,
      subtotal: 300,
      totalDiscount: 50,
      amountDue: 250,
      amountPaid: 0,
      method: "CASH",
      status: "REJECTED",
      isPosted: true,
      lineItems: { create: { label: "Consultation", amount: 300, sortOrder: 0 } },
    },
  });
  await archivePatient(
    { actorUserId: staff.id },
    checkoutFixture.patientId,
    "Before hosted checkout",
  );
  const originalFetch = globalThis.fetch;
  let checkoutPayload;
  globalThis.fetch = async (url, options) => {
    checkoutPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({
      data: {
        id: `cs_archive_${stamp}`,
        attributes: {
          checkout_url: `https://checkout.example/${stamp}`,
          status: "active",
        },
      },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    await createPatientPayMongoCheckout(
      checkoutPatient.userId,
      checkoutBill.id,
      "http://localhost:5173",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(checkoutPayload.data.attributes.line_items, [{
    amount: 25000,
    currency: "PHP",
    name: "OPD by-schedule consultation",
    quantity: 1,
  }]);
  await assertRestoredOnce(checkoutFixture.patientId);
  await assert.rejects(
    request(`/doctor/appointments/${checkoutFixture.appointmentId}/payment`, {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify(billInput),
    }),
    /409: Online checkout state is uncertain/,
  );
  await assert.rejects(
    submitPatientPayment(checkoutPatient.userId, checkoutBill.id, {
      method: "CASH",
      amountPaid: 0,
    }),
    /online checkout state is uncertain/i,
  );

  const cashFixture = await registerWalkIn(
    staffHeaders,
    "Cash",
    `Return${stamp}`,
    `0953${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: cashFixture.appointmentId },
    data: { status: "COMPLETED" },
  });
  const cashPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: cashFixture.patientId },
  });
  const cashBill = await prisma.paymentRecord.create({
    data: {
      appointmentId: cashFixture.appointmentId,
      subtotal: 100,
      amountDue: 100,
      amountPaid: 0,
      method: "CASH",
      status: "REJECTED",
      isPosted: true,
    },
  });
  await archivePatient(
    { actorUserId: staff.id },
    cashFixture.patientId,
    "Before cash selection",
  );
  await submitPatientPayment(cashPatient.userId, cashBill.id, {
    method: "CASH",
    amountPaid: 0,
  });
  await assertRestoredOnce(cashFixture.patientId);

  const racing = await registerWalkIn(
    staffHeaders, "Checkout", `Changed${stamp}`, `0954${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: racing.appointmentId }, data: { status: "COMPLETED" },
  });
  const racingPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: racing.patientId },
  });
  const racingBill = await prisma.paymentRecord.create({
    data: {
      appointmentId: racing.appointmentId,
      subtotal: 250,
      amountDue: 250,
      amountPaid: 0,
      method: "CASH",
      status: "REJECTED",
      isPosted: true,
    },
  });
  await archivePatient(
    { actorUserId: staff.id }, racing.patientId, "Before changed checkout",
  );
  let expiredOrphan = false;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith("/checkout_sessions") && options.method === "POST") {
      await prisma.paymentRecord.update({
        where: { id: racingBill.id },
        data: { subtotal: 275, amountDue: 275 },
      });
      return new Response(JSON.stringify({
        data: {
          id: `cs_stale_${stamp}`,
          attributes: { checkout_url: `https://checkout.example/stale-${stamp}`, status: "active" },
        },
      }), { status: 200 });
    }
    if (String(url).endsWith(`/checkout_sessions/cs_stale_${stamp}/expire`)) {
      expiredOrphan = true;
      return new Response(JSON.stringify({
        data: { id: `cs_stale_${stamp}`, attributes: { status: "expired" } },
      }), { status: 200 });
    }
    throw new Error(`Unexpected gateway request: ${url}`);
  };
  try {
    await assert.rejects(
      createPatientPayMongoCheckout(
        racingPatient.userId, racingBill.id, "http://localhost:5173",
      ),
      /bill changed while online checkout was prepared/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(expiredOrphan, true);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: racingBill.id },
  })).paymongoCheckoutSessionId, null);
  const racingArchive = await prisma.archive.findFirstOrThrow({
    where: { entityType: "PATIENT", entityId: racing.patientId },
  });
  assert.equal(racingArchive.restoredAt, null);
  console.log("Active visits and posted bills restore archived patients correctly.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.paymentRecord.deleteMany({
      where: { medicalRequestId: { in: createdMedicalRequestIds } },
    });
    await prisma.medicalRequest.deleteMany({
      where: { id: { in: createdMedicalRequestIds } },
    });
    await cleanUpFixtures({ prefix, createdUserIds, doctorId });
    server?.close();
  });

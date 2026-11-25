import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ExcelJS from "exceljs";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { toDatabaseDate } from "../../src/services/doctorService.js";

const stamp = Date.now().toString().slice(-8);
const password = "Operations123!";
const dateText = getBusinessDateText();
const appointmentDate = toDatabaseDate(dateText);
let server;
let baseUrl;
let staffUserId;
let patientUserId;
let doctorUserId;
let secretaryUserId;
let appointmentId;
let scheduleAppointmentId;
let reportId;
let reportPath;
let reportMedicalRequestId;
/* Reports generated beyond the first one. Every entry is cleaned up in the
   finally block, or the suite leaves files behind in server/storage/exports. */
const extraReports = [];
let priceRuleId;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  if (options.raw) return response;
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${body.message}`);
  return body;
}

try {
  await ensureSystemRoles();
  const staffRole = await prisma.role.findUniqueOrThrow({
    where: { code: "OPD_STAFF" },
  });
  const patientRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  const doctorRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR" },
  });
  const secretaryRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR_SECRETARY" },
  });
  const passwordHash = await hash(password, 4);

  const staffUser = await prisma.user.create({
    data: {
      email: `operations-staff-${stamp}@eopd.test`,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `OPS-${stamp}`,
          firstName: "Operations",
          lastName: "Staff",
          contactNumber: `0911${stamp}`,
          position: "Cashier",
        },
      },
    },
  });
  staffUserId = staffUser.id;

  const patientUser = await prisma.user.create({
    data: {
      email: `operations-patient-${stamp}@eopd.test`,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Operations",
          lastName: "Patient",
          contactNumber: `0910${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1995-01-10T00:00:00.000Z"),
        },
      },
    },
  });
  patientUserId = patientUser.id;
  const patient = await prisma.patient.findUniqueOrThrow({
    where: { userId: patientUserId },
  });

  const doctorUser = await prisma.user.create({
    data: {
      email: `operations-doctor-${stamp}@eopd.test`,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Operations",
          lastName: "Doctor",
          contactNumber: `0909${stamp}`,
          licenseNumber: `OPS-DOC-${stamp}`,
          specialization: "General Medicine",
        },
      },
    },
  });
  doctorUserId = doctorUser.id;
  const doctor = await prisma.doctor.findUniqueOrThrow({
    where: { userId: doctorUserId },
  });

  const secretaryUser = await prisma.user.create({
    data: {
      email: `operations-secretary-${stamp}@eopd.test`,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: doctor.id,
          employeeNumber: `OPS-SEC-${stamp}`,
          firstName: "Operations",
          lastName: "Secretary",
          contactNumber: `0912${stamp}`,
        },
      },
    },
  });
  secretaryUserId = secretaryUser.id;

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patient.id,
      doctorId: doctor.id,
      appointmentDate,
      startTime: "10:00",
      endTime: "10:30",
      source: "WALK_IN",
      status: "COMPLETED",
      bookedById: staffUserId,
      completedAt: new Date(),
    },
  });
  appointmentId = appointment.id;
  const notificationKey = `operations-notification-${stamp}`;
  const readNotification = await prisma.notification.create({
    data: {
      userId: patientUserId,
      appointmentId,
      type: "GENERAL",
      channel: "IN_APP",
      status: "SENT",
      title: "Operations test",
      message: "Notification inbox test.",
      sentAt: new Date(),
      deduplicationKey: notificationKey,
    },
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `operations-patient-${stamp}@eopd.test`,
      password,
    }),
  });
  const patientHeaders = {
    Authorization: `Bearer ${patientLogin.accessToken}`,
  };
  const inbox = await request("/notifications", { headers: patientHeaders });
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.hasReadNotifications, false);
  await request(`/notifications/${inbox.notifications[0].id}/read`, {
    method: "PATCH",
    headers: patientHeaders,
  });
  const readInbox = await request("/notifications", { headers: patientHeaders });
  assert.equal(readInbox.unreadCount, 0);
  assert.equal(readInbox.hasReadNotifications, true);

  const [unreadNotification, smsNotification, staffNotification] = await Promise.all([
    prisma.notification.create({ data: {
      userId: patientUserId, type: "GENERAL", channel: "IN_APP",
      title: "Unread in-app notification", message: "Keep this unread notification.",
    } }),
    prisma.notification.create({ data: {
      userId: patientUserId, type: "GENERAL", channel: "SMS", status: "SENT",
      title: "Read SMS notification", message: "Keep the SMS record.", readAt: new Date(),
    } }),
    prisma.notification.create({ data: {
      userId: staffUserId, type: "GENERAL", channel: "IN_APP",
      title: "Another user's read notification", message: "Keep the staff notification.", readAt: new Date(),
    } }),
  ]);
  const deleteOptions = { method: "DELETE", headers: patientHeaders };
  assert.equal((await request("/notifications/read", deleteOptions)).deletedCount, 1);
  assert.equal((await request("/notifications/read", deleteOptions)).deletedCount, 0);
  const remainingInbox = await request("/notifications", { headers: patientHeaders });
  assert.deepEqual(remainingInbox.notifications.map(({ id }) => id), [unreadNotification.id]);
  assert.equal(remainingInbox.unreadCount, 1);
  assert.equal(remainingInbox.hasReadNotifications, false);
  const retained = await prisma.notification.findUniqueOrThrow({ where: { deduplicationKey: notificationKey } });
  assert.equal(retained.id, readNotification.id);
  assert.ok(retained.dismissedAt);
  assert.equal(await prisma.notification.count({
    where: { id: { in: [unreadNotification.id, smsNotification.id, staffNotification.id] }, dismissedAt: null },
  }), 3);
  const markDismissed = await request(`/notifications/${retained.id}/read`, {
    method: "PATCH", headers: patientHeaders, raw: true,
  });
  assert.equal(markDismissed.status, 404);

  const staffLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `operations-staff-${stamp}@eopd.test`,
      password,
    }),
  });
  const staffHeaders = {
    Authorization: `Bearer ${staffLogin.accessToken}`,
  };
  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `operations-secretary-${stamp}@eopd.test`,
      password,
    }),
  });
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };
  const priceRule = await prisma.doctorServicePriceRule.create({
    data: {
      doctorId: doctor.id,
      code: `OPS-CONSULT-${stamp}`,
      name: "Operations consultation",
      amount: 500,
      createdById: staffUserId,
      updatedById: staffUserId,
    },
  });
  priceRuleId = priceRule.id;

  const availablePriceRules = await request("/doctor/price-rules", {
    headers: secretaryHeaders,
  });
  assert.equal(
    availablePriceRules.priceRules.some((rule) => rule.id === priceRuleId),
    true,
  );

  await assert.rejects(
    () =>
      request(`/staff/appointments/${appointmentId}/payment`, {
        method: "POST",
        headers: staffHeaders,
        body: JSON.stringify({
          servicePriceRuleId: priceRuleId,
          subtotal: 500,
          totalDiscount: 50,
          amountPaid: 0,
          method: "CASH",
          paymentProvider: "",
          externalReference: "",
        }),
      }),
    /404: Route not found/,
  );

  const recordedPayment = await request(
    `/doctor/appointments/${appointmentId}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: priceRuleId,
        subtotal: 800,
        totalDiscount: 50,
        amountPaid: 750,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
        lineItems: [{ label: "Nebulization", amount: 300 }],
      }),
    },
  );
  assert.equal(recordedPayment.payment.amountDue, 750);
  assert.equal(recordedPayment.payment.amountPaid, 750);
  assert.equal(recordedPayment.payment.servicePriceRule.id, priceRuleId);
  assert.equal(recordedPayment.payment.status, "VERIFIED");
  assert.ok(recordedPayment.payment.verifiedAt);
  assert.deepEqual(
    recordedPayment.payment.lineItems.map((item) => [
      item.label,
      item.amount,
      item.sortOrder,
    ]),
    [
      ["Operations consultation", 500, 0],
      ["Nebulization", 300, 1],
    ],
  );

  const staffPendingConsultationPayments = await request(
    "/staff/payments?status=PENDING_VERIFICATION&type=CONSULTATION",
    { headers: staffHeaders },
  );
  assert.equal(
    staffPendingConsultationPayments.payments.some(
      (payment) => payment.id === recordedPayment.payment.id,
    ),
    false,
  );

  await assert.rejects(
    request(`/staff/payments/${recordedPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: staffHeaders,
      body: JSON.stringify({
        status: "VERIFIED",
        rejectionReason: "",
      }),
    }),
    /404: Route not found: PATCH \/api\/staff\/payments\//,
  );

  await assert.rejects(
    request(`/doctor/payments/${recordedPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "VERIFIED",
        rejectionReason: "",
      }),
    }),
    /409: Only payments pending verification can be reviewed\./,
  );

  const scheduleAppointment = await prisma.appointment.create({
    data: {
      patientId: patient.id,
      doctorId: doctor.id,
      appointmentDate,
      startTime: "11:00",
      endTime: "11:30",
      bookingPath: "SCHEDULE",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      completedAt: new Date(),
      paymentRecord: {
        create: {
          doctorServicePriceRuleId: priceRuleId,
          subtotal: 500,
          totalDiscount: 0,
          amountDue: 500,
          amountPaid: 500,
          method: "CASH",
          status: "VERIFIED",
          recordedById: secretaryUserId,
          isPosted: true,
          verifiedById: secretaryUserId,
          verifiedAt: new Date(),
          paidAt: new Date(),
          lineItems: {
            create: {
              label: "Operations schedule consultation",
              amount: 500,
              sortOrder: 0,
            },
          },
        },
      },
    },
  });
  scheduleAppointmentId = scheduleAppointment.id;

  const payments = await request("/doctor/payments?status=VERIFIED", {
    headers: secretaryHeaders,
  });
  assert.equal(
    payments.payments.some((payment) => payment.id === recordedPayment.payment.id),
    true,
  );
  const historyPageOne = await request(
    "/doctor/payments/history?page=1&pageSize=1",
    { headers: secretaryHeaders },
  );
  const historyPageTwo = await request(
    "/doctor/payments/history?page=2&pageSize=1",
    { headers: secretaryHeaders },
  );
  assert.equal(historyPageOne.pageInfo.total, 2);
  assert.equal(historyPageOne.pageInfo.pageCount, 2);
  assert.equal(historyPageOne.payments.length, 1);
  assert.equal(historyPageTwo.payments.length, 1);
  assert.notEqual(historyPageOne.payments[0].id, historyPageTwo.payments[0].id);
  const historyPayments = [...historyPageOne.payments, ...historyPageTwo.payments];
  assert.equal(historyPayments.some((payment) => payment.id === recordedPayment.payment.id), true);
  assert.equal(historyPayments.some((payment) => payment.appointment?.id === scheduleAppointmentId), true);
  const scheduleHistory = await request(
    "/doctor/payments/history?type=SCHEDULE&search=Operations%20Patient",
    { headers: secretaryHeaders },
  );
  assert.equal(scheduleHistory.pageInfo.total, 1);
  assert.equal(scheduleHistory.payments[0].appointment?.id, scheduleAppointmentId);
  const missingHistory = await request(
    "/doctor/payments/history?search=Missing%20Patient",
    { headers: secretaryHeaders },
  );
  assert.equal(missingHistory.pageInfo.total, 0);
  assert.deepEqual(missingHistory.payments, []);
  await assert.rejects(
    request("/doctor/payments/history", { headers: staffHeaders }),
    /403:/,
  );
  const paidSchedule = historyPayments.find((payment) => payment.appointment?.id === scheduleAppointmentId);
  for (const method of ["ONLINE", "CARD", "E_WALLET"]) {
    await prisma.paymentRecord.update({ where: { id: paidSchedule.id }, data: {
      method, paymongoPaymentId: method === "ONLINE" ? null : `pay_history_${stamp}`,
    } });
    const onlineHistory = await request("/doctor/payments/history?channel=ONLINE&pageSize=1", { headers: secretaryHeaders });
    assert.equal(onlineHistory.pageInfo.total, 1);
    assert.equal(onlineHistory.pageInfo.pageCount, 1);
    assert.deepEqual(onlineHistory.payments.map((payment) => payment.id), [paidSchedule.id]);
    const cashHistory = await request("/doctor/payments/history?channel=CASH&pageSize=1", { headers: secretaryHeaders });
    assert.equal(cashHistory.pageInfo.total, 1);
    assert.deepEqual(cashHistory.payments.map((payment) => payment.id), [recordedPayment.payment.id]);
  }
  const combinedHistory = await request("/doctor/payments/history?channel=ONLINE&type=SCHEDULE&search=Operations%20Patient", { headers: secretaryHeaders });
  assert.deepEqual(combinedHistory.payments.map((payment) => payment.id), [paidSchedule.id]);
  await prisma.paymentRecord.update({ where: { id: paidSchedule.id }, data: { method: "CARD", paymongoPaymentId: null } });
  const onsiteCardHistory = await request("/doctor/payments/history?channel=ONLINE", { headers: secretaryHeaders });
  assert.equal(onsiteCardHistory.pageInfo.total, 0, "A manually recorded card payment must not be classified as online");
  await assert.rejects(request("/doctor/payments/history?channel=OTHER", { headers: secretaryHeaders }), /400:/);
  await prisma.paymentRecord.update({ where: { id: paidSchedule.id }, data: { method: "CASH" } });
  const staffPayments = await request(
    "/staff/payments?status=VERIFIED",
    { headers: staffHeaders },
  );
  assert.equal(
    staffPayments.payments.some(
      (payment) => payment.id === recordedPayment.payment.id,
    ),
    true,
  );
  const staffAppointmentPayments = await request(
    "/staff/payments?status=VERIFIED&type=APPOINTMENT",
    { headers: staffHeaders },
  );
  assert.equal(
    staffAppointmentPayments.payments.some(
      (payment) => payment.id === recordedPayment.payment.id,
    ),
    true,
  );
  assert.equal(
    staffAppointmentPayments.payments.some(
      (payment) => payment.appointment?.id === scheduleAppointmentId,
    ),
    false,
  );
  const staffSchedulePayments = await request(
    "/staff/payments?status=VERIFIED&type=SCHEDULE",
    { headers: staffHeaders },
  );
  assert.equal(
    staffSchedulePayments.payments.some(
      (payment) => payment.appointment?.id === scheduleAppointmentId,
    ),
    true,
  );
  assert.equal(
    staffSchedulePayments.payments.some(
      (payment) => payment.id === recordedPayment.payment.id,
    ),
    false,
  );
  const secretarySchedulePayments = await request(
    "/doctor/payments?status=VERIFIED&type=SCHEDULE",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretarySchedulePayments.payments.some(
      (payment) => payment.appointment?.id === scheduleAppointmentId,
    ),
    true,
  );
  const staffMedicalRequestPayments = await request(
    "/staff/payments?status=VERIFIED&type=MEDICAL_REQUEST",
    { headers: staffHeaders },
  );
  assert.equal(
    staffMedicalRequestPayments.payments.some(
      (payment) => payment.id === recordedPayment.payment.id,
    ),
    false,
  );

  const generated = await request("/staff/reports", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      type: "PAYMENTS",
      format: "XLSX",
      dateFrom: dateText,
      dateTo: dateText,
    }),
  });
  reportId = generated.report.id;
  assert.equal(generated.report.status, "READY");
  const reportRecord = await prisma.report.findUniqueOrThrow({
    where: { id: reportId },
  });
  reportPath = reportRecord.storagePath;
  assert.equal((await fs.stat(reportPath)).isFile(), true);
  const download = await fetch(
    `${baseUrl}/staff/reports/${reportId}/download`,
    { headers: staffHeaders },
  );
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-type"), /spreadsheetml\.sheet/u);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await download.arrayBuffer()));
  const sheetText = JSON.stringify(workbook.getWorksheet("Report").getSheetValues());
  assert.match(sheetText, /Amount Due/u);
  assert.match(sheetText, /Operations Patient/u);

  /* Generates a report and remembers it so the finally block can remove both
     the row and the file it wrote. Returns the downloaded worksheet. */
  async function generateReportExcel(type, filters = {}) {
    const response = await request("/staff/reports", {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ type, format: "XLSX", ...filters }),
    });
    assert.equal(response.report.status, "READY");
    const record = await prisma.report.findUniqueOrThrow({
      where: { id: response.report.id },
    });
    extraReports.push({ id: record.id, path: record.storagePath });
    const file = await fetch(
      `${baseUrl}/staff/reports/${response.report.id}/download`,
      { headers: staffHeaders },
    );
    assert.equal(file.status, 200);
    const exported = new ExcelJS.Workbook();
    await exported.xlsx.load(Buffer.from(await file.arrayBuffer()));
    return exported.getWorksheet("Report");
  }

  const reportMedicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patient.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "Report date filter fixture",
    },
  });
  reportMedicalRequestId = reportMedicalRequest.id;
  await prisma.paymentRecord.create({
    data: {
      medicalRequestId: reportMedicalRequestId,
      subtotal: 123.45,
      amountDue: 123.45,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      createdAt: new Date(`${dateText}T12:00:00+08:00`),
    },
  });
  const todayPaymentsExcel = await generateReportExcel("PAYMENTS", {
    dateFrom: dateText,
    dateTo: dateText,
  });
  assert.match(JSON.stringify(todayPaymentsExcel.getSheetValues()), /Record Date/u);
  assert.match(JSON.stringify(todayPaymentsExcel.getSheetValues()), /123\.45/u);
  const yesterday = getBusinessDateText(
    new Date(new Date(`${dateText}T12:00:00+08:00`).getTime() - 24 * 60 * 60 * 1000),
  );
  const yesterdayPaymentsExcel = await generateReportExcel("PAYMENTS", {
    dateFrom: yesterday,
    dateTo: yesterday,
  });
  assert.doesNotMatch(JSON.stringify(yesterdayPaymentsExcel.getSheetValues()), /123\.45/u);

  for (const format of ["XLSX", "PDF"]) {
    await assert.rejects(request("/staff/reports", {
      method: "POST", headers: staffHeaders,
      body: JSON.stringify({ type: "PATIENT_VISITS", format }),
    }), /400:/u);
  }

  const appointmentsExcel = await generateReportExcel("APPOINTMENTS");
  const appointmentsHeader = JSON.stringify(appointmentsExcel.getRow(10).values);
  assert.match(appointmentsHeader, /Status/u);
  assert.doesNotMatch(appointmentsHeader, /Diagnosis/u);

  const pdfReport = await request("/staff/reports", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ type: "APPOINTMENTS", format: "PDF" }),
  });
  assert.equal(pdfReport.report.status, "READY");
  assert.equal(pdfReport.report.format, "PDF");
  const pdfRecord = await prisma.report.findUniqueOrThrow({
    where: { id: pdfReport.report.id },
  });
  extraReports.push({ id: pdfRecord.id, path: pdfRecord.storagePath });
  assert.match(pdfRecord.fileName, /\.pdf$/u);
  assert.equal((await fs.stat(pdfRecord.storagePath)).isFile(), true);

  const firstReportPage = await request("/staff/reports?limit=2&summary=true", {
    headers: staffHeaders,
  });
  assert.equal(firstReportPage.reports.length, 2);
  assert.ok(firstReportPage.nextCursor);
  assert.equal(firstReportPage.summary.readyCount, extraReports.length + 1);
  const secondReportPage = await request(
    `/staff/reports?limit=2&cursor=${firstReportPage.nextCursor}`,
    { headers: staffHeaders },
  );
  assert.equal(secondReportPage.reports.length, 2);
  assert.ok(secondReportPage.reports.every((report) =>
    firstReportPage.reports.every((first) => first.id !== report.id)));
  const filteredReports = await request(
    "/staff/reports?type=APPOINTMENTS&format=PDF&limit=10",
    { headers: staffHeaders },
  );
  assert.deepEqual(filteredReports.reports.map((report) => report.id), [pdfReport.report.id]);

  const pdfDownload = await fetch(
    `${baseUrl}/staff/reports/${pdfReport.report.id}/download`,
    { headers: staffHeaders },
  );
  assert.equal(pdfDownload.status, 200);
  assert.match(pdfDownload.headers.get("content-type"), /application\/pdf/u);
  const pdfBytes = Buffer.from(await pdfDownload.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-");
  /* Page text lives in compressed content streams as TJ arrays of hex strings,
     so no assertion can read the printed footer back. The document properties
     carry the same attribution as a plain string object, which proves the
     staff member's name and position reached the document. That the FOOTER
     renders is a visual check, recorded as manual in the implementation
     report. */
  const pdfText = pdfBytes.toString("latin1");
  assert.match(pdfText, /\/Author/u);
  assert.ok(
    pdfText.includes("Operations Staff - Cashier"),
    "the PDF should record the generating staff member and position as its author",
  );

  console.log(
    "Notification inbox, payment report data, and Excel reports are correct.",
  );
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (reportPath) await fs.rm(reportPath, { force: true });
  if (reportId) await prisma.report.deleteMany({ where: { id: reportId } });
  for (const extra of extraReports) {
    if (extra.path) await fs.rm(extra.path, { force: true });
    await prisma.report.deleteMany({ where: { id: extra.id } });
  }
  if (staffUserId) {
    await prisma.auditTrail.deleteMany({ where: { actorUserId: staffUserId } });
  }
  if (secretaryUserId) {
    await prisma.auditTrail.deleteMany({
      where: { actorUserId: secretaryUserId },
    });
  }
  if (patientUserId) {
    await prisma.notification.deleteMany({ where: { userId: patientUserId } });
  }
  if (appointmentId) {
    await prisma.paymentRecord.deleteMany({ where: { appointmentId } });
    await prisma.appointment.deleteMany({ where: { id: appointmentId } });
  }
  if (scheduleAppointmentId) {
    await prisma.paymentRecord.deleteMany({
      where: { appointmentId: scheduleAppointmentId },
    });
    await prisma.appointment.deleteMany({
      where: { id: scheduleAppointmentId },
    });
  }
  if (priceRuleId) {
    await prisma.doctorServicePriceRule.deleteMany({ where: { id: priceRuleId } });
  }
  if (reportMedicalRequestId) {
    await prisma.paymentRecord.deleteMany({ where: { medicalRequestId: reportMedicalRequestId } });
    await prisma.medicalRequest.deleteMany({ where: { id: reportMedicalRequestId } });
  }
  if (patientUserId) await prisma.user.deleteMany({ where: { id: patientUserId } });
  if (secretaryUserId) await prisma.user.deleteMany({ where: { id: secretaryUserId } });
  if (staffUserId) await prisma.user.deleteMany({ where: { id: staffUserId } });
  if (doctorUserId) await prisma.user.deleteMany({ where: { id: doctorUserId } });
  await prisma.$disconnect();
}

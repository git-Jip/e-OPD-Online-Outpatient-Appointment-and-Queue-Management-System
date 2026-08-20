import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { toDatabaseDate } from "./doctorService.js";
import { getStaffForUser } from "./staffService.js";

function fullName(person) {
  return [
    person.firstName,
    person.middleName,
    person.lastName,
    person.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function serializePayment(payment) {
  return {
    id: payment.id,
    servicePriceRule: payment.servicePriceRule
      ? {
          id: payment.servicePriceRule.id,
          code: payment.servicePriceRule.code,
          name: payment.servicePriceRule.name,
          amount: Number(payment.servicePriceRule.amount),
        }
      : null,
    subtotal: Number(payment.subtotal),
    totalDiscount: Number(payment.totalDiscount),
    amountDue: Number(payment.amountDue),
    amountPaid: Number(payment.amountPaid),
    method: payment.method,
    status: payment.status,
    paymentProvider: payment.paymentProvider,
    externalReference: payment.externalReference,
    paidAt: payment.paidAt?.toISOString() ?? null,
    verifiedAt: payment.verifiedAt?.toISOString() ?? null,
    rejectionReason: payment.rejectionReason,
    appointment: {
      id: payment.appointment.id,
      appointmentDate: dateText(payment.appointment.appointmentDate),
      startTime: payment.appointment.startTime,
      status: payment.appointment.status,
      patient: {
        id: payment.appointment.patient.id,
        name: fullName(payment.appointment.patient),
        contactNumber: payment.appointment.patient.contactNumber,
      },
      doctor: {
        id: payment.appointment.doctor.id,
        name: fullName(payment.appointment.doctor),
      },
    },
  };
}

const paymentInclude = {
  appointment: {
    include: {
      patient: true,
      doctor: true,
    },
  },
  servicePriceRule: true,
};

async function writeAudit(userId, action, entityType, entityId, values) {
  await prisma.auditTrail.create({
    data: {
      actorUserId: userId,
      action,
      entityType,
      entityId,
      newValues: values,
    },
  });
}

async function getActiveSecretaryForUser(userId) {
  const secretary = await prisma.doctorSecretary.findUnique({
    where: { userId },
    include: { assignedDoctor: true },
  });

  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Doctor secretary profile not found.", 404);
  }

  return secretary;
}

function serializeServicePriceRule(rule) {
  return {
    id: rule.id,
    code: rule.code,
    name: rule.name,
    description: rule.description ?? "",
    amount: Number(rule.amount),
  };
}

export async function listActiveServicePriceRules() {
  const rules = await prisma.servicePriceRule.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    take: 200,
  });

  return rules.map(serializeServicePriceRule);
}

async function resolveBillingInput(input) {
  if (!input.servicePriceRuleId) {
    return {
      servicePriceRuleId: null,
      subtotal: input.subtotal,
      totalDiscount: input.totalDiscount,
      amountDue: input.subtotal - input.totalDiscount,
    };
  }

  const rule = await prisma.servicePriceRule.findFirst({
    where: {
      id: input.servicePriceRuleId,
      isActive: true,
    },
  });

  if (!rule) {
    throw new AppError("Select an active service price rule.", 400);
  }

  const subtotal = Number(rule.amount);
  if (input.totalDiscount > subtotal) {
    throw new AppError("Discount cannot exceed the subtotal.", 400);
  }

  return {
    servicePriceRuleId: rule.id,
    subtotal,
    totalDiscount: input.totalDiscount,
    amountDue: subtotal - input.totalDiscount,
  };
}

export async function listPayments(userId, query) {
  await getStaffForUser(userId);
  const payments = await prisma.paymentRecord.findMany({
    where: {
      status: query.status,
      appointment: query.date
        ? { appointmentDate: toDatabaseDate(query.date) }
        : undefined,
    },
    include: paymentInclude,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return payments.map(serializePayment);
}

export async function listSecretaryPayments(userId, query) {
  const secretary = await getActiveSecretaryForUser(userId);
  const payments = await prisma.paymentRecord.findMany({
    where: {
      status: query.status,
      appointment: {
        doctorId: secretary.assignedDoctorId,
        appointmentDate: query.date ? toDatabaseDate(query.date) : undefined,
      },
    },
    include: paymentInclude,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return payments.map(serializePayment);
}

export async function recordPayment(userId, appointmentId, input) {
  await getStaffForUser(userId);
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: { patient: true },
  });
  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }
  if (appointment.status === "CANCELLED") {
    throw new AppError("A cancelled appointment cannot be billed.", 409);
  }

  const existing = await prisma.paymentRecord.findUnique({
    where: { appointmentId },
  });
  if (existing?.status === "VERIFIED") {
    throw new AppError("A verified payment cannot be edited.", 409);
  }

  const billing = await resolveBillingInput(input);
  const amountDue = billing.amountDue;
  const status =
    input.amountPaid >= amountDue && amountDue > 0
      ? "PENDING_VERIFICATION"
      : "UNPAID";

  let paymentId;
  try {
    paymentId = await prisma.$transaction(async (transaction) => {
      const payment = await transaction.paymentRecord.upsert({
        where: { appointmentId },
        update: {
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: input.amountPaid,
          method: input.method,
          status,
          paymentProvider: input.paymentProvider || null,
          externalReference: input.externalReference || null,
          paidAt: input.amountPaid > 0 ? new Date() : null,
          recordedById: userId,
          verifiedById: null,
          verifiedAt: null,
          rejectionReason: null,
        },
        create: {
          appointmentId,
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: input.amountPaid,
          method: input.method,
          status,
          paymentProvider: input.paymentProvider || null,
          externalReference: input.externalReference || null,
          paidAt: input.amountPaid > 0 ? new Date() : null,
          recordedById: userId,
        },
      });
      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Payment record updated",
          message:
            status === "PENDING_VERIFICATION"
              ? "Your payment was recorded and is pending verification."
              : `Your current amount due is PHP ${amountDue.toFixed(2)}.`,
          sentAt: new Date(),
        },
      });
      return payment.id;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }
    throw error;
  }

  const payment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  await writeAudit(userId, "PAYMENT_RECORDED", "PAYMENT", payment.id, {
    servicePriceRuleId: billing.servicePriceRuleId,
    amountDue,
    amountPaid: input.amountPaid,
    status,
  });
  return serializePayment(payment);
}

export async function recordSecretaryPayment(userId, appointmentId, input) {
  const secretary = await getActiveSecretaryForUser(userId);
  const appointment = await prisma.appointment.findFirst({
    where: {
      id: appointmentId,
      doctorId: secretary.assignedDoctorId,
    },
    include: { patient: true },
  });

  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }
  if (appointment.status === "CANCELLED") {
    throw new AppError("A cancelled appointment cannot be billed.", 409);
  }

  const existing = await prisma.paymentRecord.findUnique({
    where: { appointmentId },
  });
  if (existing?.status === "VERIFIED") {
    throw new AppError("A verified payment cannot be edited.", 409);
  }

  const billing = await resolveBillingInput(input);
  const amountDue = billing.amountDue;
  const status =
    input.amountPaid >= amountDue && amountDue > 0
      ? "PENDING_VERIFICATION"
      : "UNPAID";

  let paymentId;
  try {
    paymentId = await prisma.$transaction(async (transaction) => {
      const payment = await transaction.paymentRecord.upsert({
        where: { appointmentId },
        update: {
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: input.amountPaid,
          method: input.method,
          status,
          paymentProvider: input.paymentProvider || null,
          externalReference: input.externalReference || null,
          paidAt: input.amountPaid > 0 ? new Date() : null,
          recordedById: userId,
          verifiedById: null,
          verifiedAt: null,
          rejectionReason: null,
        },
        create: {
          appointmentId,
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: input.amountPaid,
          method: input.method,
          paymentProvider: input.paymentProvider || null,
          externalReference: input.externalReference || null,
          paidAt: input.amountPaid > 0 ? new Date() : null,
          recordedById: userId,
          status,
        },
      });
      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: "Payment record updated",
          message:
            status === "PENDING_VERIFICATION"
              ? "Your payment was recorded and is pending verification."
              : `Your current amount due is PHP ${amountDue.toFixed(2)}.`,
          sentAt: new Date(),
        },
      });
      return payment.id;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }
    throw error;
  }

  const payment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  await writeAudit(userId, "PAYMENT_RECORDED", "PAYMENT", payment.id, {
    servicePriceRuleId: billing.servicePriceRuleId,
    amountDue,
    amountPaid: input.amountPaid,
    status,
  });
  return serializePayment(payment);
}

export async function verifyPayment(userId, paymentId, input) {
  await getStaffForUser(userId);
  const payment = await prisma.paymentRecord.findUnique({
    where: { id: paymentId },
    include: paymentInclude,
  });
  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  if (payment.status !== "PENDING_VERIFICATION") {
    throw new AppError(
      "Only payments pending verification can be reviewed.",
      409,
    );
  }
  if (
    input.status === "VERIFIED" &&
    Number(payment.amountPaid) < Number(payment.amountDue)
  ) {
    throw new AppError("The full amount due must be paid before verification.", 409);
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: paymentId },
      data: {
        status: input.status,
        verifiedById: userId,
        verifiedAt: new Date(),
        rejectionReason:
          input.status === "REJECTED" ? input.rejectionReason : null,
      },
    });
    await transaction.notification.create({
      data: {
        userId: payment.appointment.patient.userId,
        appointmentId: payment.appointmentId,
        type: "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title:
          input.status === "VERIFIED"
            ? "Payment verified"
            : "Payment verification rejected",
        message:
          input.status === "VERIFIED"
            ? "Your OPD payment has been verified."
            : `Payment verification was rejected: ${input.rejectionReason}`,
        sentAt: new Date(),
      },
    });
  });

  const updated = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  await writeAudit(userId, "PAYMENT_VERIFIED", "PAYMENT", paymentId, {
    status: input.status,
  });
  return serializePayment(updated);
}

export async function verifySecretaryPayment(userId, paymentId, input) {
  const secretary = await getActiveSecretaryForUser(userId);
  const payment = await prisma.paymentRecord.findFirst({
    where: {
      id: paymentId,
      appointment: {
        doctorId: secretary.assignedDoctorId,
      },
    },
    include: paymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }
  if (payment.status !== "PENDING_VERIFICATION") {
    throw new AppError(
      "Only payments pending verification can be reviewed.",
      409,
    );
  }
  if (
    input.status === "VERIFIED" &&
    Number(payment.amountPaid) < Number(payment.amountDue)
  ) {
    throw new AppError("The full amount due must be paid before verification.", 409);
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.paymentRecord.update({
      where: { id: paymentId },
      data: {
        status: input.status,
        verifiedById: userId,
        verifiedAt: new Date(),
        rejectionReason:
          input.status === "REJECTED" ? input.rejectionReason : null,
      },
    });
    await transaction.notification.create({
      data: {
        userId: payment.appointment.patient.userId,
        appointmentId: payment.appointmentId,
        type: "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title:
          input.status === "VERIFIED"
            ? "Payment verified"
            : "Payment verification rejected",
        message:
          input.status === "VERIFIED"
            ? "Your OPD payment has been verified."
            : `Payment verification was rejected: ${input.rejectionReason}`,
        sentAt: new Date(),
      },
    });
  });

  const updated = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  await writeAudit(userId, "PAYMENT_VERIFIED", "PAYMENT", paymentId, {
    status: input.status,
  });
  return serializePayment(updated);
}

function exportDirectory() {
  return path.resolve(process.cwd(), env.EXPORT_DIRECTORY);
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(headers, rows) {
  const lines = [
    headers.map((header) => csvEscape(header.label)).join(","),
    ...rows.map((row) =>
      headers.map((header) => csvEscape(row[header.key])).join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

function appointmentDateFilter(filters) {
  if (!filters.dateFrom && !filters.dateTo) return undefined;
  return {
    ...(filters.dateFrom
      ? { gte: toDatabaseDate(filters.dateFrom) }
      : {}),
    ...(filters.dateTo ? { lte: toDatabaseDate(filters.dateTo) } : {}),
  };
}

async function buildReport(type, filters) {
  const dateFilter = appointmentDateFilter(filters);

  if (type === "APPOINTMENTS" || type === "PATIENT_VISITS") {
    const appointments = await prisma.appointment.findMany({
      where: {
        appointmentDate: dateFilter,
        status: type === "PATIENT_VISITS" ? "COMPLETED" : undefined,
      },
      include: { patient: true, doctor: true },
      orderBy: [{ appointmentDate: "asc" }, { startTime: "asc" }],
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "time", label: "Time" },
        { key: "patient", label: "Patient" },
        { key: "doctor", label: "Doctor" },
        { key: "source", label: "Source" },
        { key: "status", label: "Status" },
      ],
      rows: appointments.map((appointment) => ({
        date: dateText(appointment.appointmentDate),
        time: `${appointment.startTime}-${appointment.endTime}`,
        patient: fullName(appointment.patient),
        doctor: fullName(appointment.doctor),
        source: appointment.source,
        status: appointment.status,
      })),
    };
  }

  if (type === "QUEUE") {
    const queues = await prisma.queue.findMany({
      where: { queueSession: { queueDate: dateFilter } },
      include: {
        patient: true,
        priorityRequest: true,
        queueSession: { include: { doctor: true } },
      },
      orderBy: { checkedInAt: "asc" },
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "doctor", label: "Doctor" },
        { key: "number", label: "Queue Number" },
        { key: "patient", label: "Patient" },
        { key: "status", label: "Status" },
        { key: "priority", label: "Priority Category" },
        { key: "verification", label: "Priority Verification" },
      ],
      rows: queues.map((queue) => ({
        date: dateText(queue.queueSession.queueDate),
        doctor: fullName(queue.queueSession.doctor),
        number: queue.queueNumber,
        patient: fullName(queue.patient),
        status: queue.status,
        priority: queue.priorityRequest?.category ?? "",
        verification: queue.priorityRequest?.status ?? "",
      })),
    };
  }

  if (type === "PAYMENTS") {
    const payments = await prisma.paymentRecord.findMany({
      where: { appointment: { appointmentDate: dateFilter } },
      include: paymentInclude,
      orderBy: { createdAt: "asc" },
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "patient", label: "Patient" },
        { key: "doctor", label: "Doctor" },
        { key: "due", label: "Amount Due" },
        { key: "paid", label: "Amount Paid" },
        { key: "method", label: "Method" },
        { key: "status", label: "Status" },
      ],
      rows: payments.map((payment) => ({
        date: dateText(payment.appointment.appointmentDate),
        patient: fullName(payment.appointment.patient),
        doctor: fullName(payment.appointment.doctor),
        due: Number(payment.amountDue).toFixed(2),
        paid: Number(payment.amountPaid).toFixed(2),
        method: payment.method,
        status: payment.status,
      })),
    };
  }

  const schedules = await prisma.doctorSchedule.findMany({
    include: { doctor: true },
    orderBy: [{ doctor: { lastName: "asc" } }, { dayOfWeek: "asc" }],
  });
  return {
    headers: [
      { key: "doctor", label: "Doctor" },
      { key: "day", label: "Day" },
      { key: "start", label: "Start Time" },
      { key: "end", label: "End Time" },
      { key: "slot", label: "Slot Minutes" },
      { key: "capacity", label: "Patients Per Slot" },
      { key: "active", label: "Active" },
    ],
    rows: schedules.map((schedule) => ({
      doctor: fullName(schedule.doctor),
      day: schedule.dayOfWeek,
      start: schedule.startTime,
      end: schedule.endTime,
      slot: schedule.slotDurationMinutes,
      capacity: schedule.maxPatients,
      active: schedule.isActive ? "Yes" : "No",
    })),
  };
}

function serializeReport(report) {
  return {
    id: report.id,
    type: report.type,
    format: report.format,
    status: report.status,
    filters: report.filters,
    fileName: report.fileName,
    errorMessage: report.errorMessage,
    createdAt: report.createdAt.toISOString(),
    generatedAt: report.generatedAt?.toISOString() ?? null,
  };
}

export async function listReports(userId) {
  await getStaffForUser(userId);
  const reports = await prisma.report.findMany({
    where: { generatedById: userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return reports.map(serializeReport);
}

export async function createReport(userId, input) {
  await getStaffForUser(userId);
  const filters = {
    dateFrom: input.dateFrom || null,
    dateTo: input.dateTo || null,
  };
  const record = await prisma.report.create({
    data: {
      type: input.type,
      format: "CSV",
      filters,
      generatedById: userId,
    },
  });

  try {
    const exportData = await buildReport(input.type, filters);
    const directory = exportDirectory();
    await fs.mkdir(directory, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
    const fileName = `${input.type.toLowerCase()}-${stamp}.csv`;
    const storagePath = path.join(directory, fileName);
    await fs.writeFile(
      storagePath,
      toCsv(exportData.headers, exportData.rows),
      "utf8",
    );
    const updated = await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "READY",
        fileName,
        storagePath,
        generatedAt: new Date(),
      },
    });
    await writeAudit(userId, "REPORT_GENERATED", "REPORT", record.id, {
      type: input.type,
      rows: exportData.rows.length,
    });
    return serializeReport(updated);
  } catch (error) {
    await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        errorMessage: String(error.message).slice(0, 500),
      },
    });
    throw error;
  }
}

export async function getReportDownload(userId, reportId) {
  await getStaffForUser(userId);
  const report = await prisma.report.findFirst({
    where: { id: reportId, generatedById: userId, status: "READY" },
  });
  if (!report?.storagePath || !report.fileName) {
    throw new AppError("Completed report not found.", 404);
  }
  const directory = exportDirectory();
  const resolvedPath = path.resolve(report.storagePath);
  if (!resolvedPath.startsWith(`${directory}${path.sep}`)) {
    throw new AppError("The report path is invalid.", 400);
  }
  try {
    await fs.access(resolvedPath);
  } catch {
    throw new AppError("The report file is no longer available.", 404);
  }
  return { fileName: report.fileName, storagePath: resolvedPath };
}

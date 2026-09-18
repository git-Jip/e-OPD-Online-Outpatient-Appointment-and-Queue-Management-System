import assert from "node:assert/strict";
import crypto from "node:crypto";
import { hash } from "bcryptjs";

process.env.PAYMONGO_SECRET_KEY = "sk_test_eopd_qr_integration";
process.env.PAYMONGO_PUBLIC_KEY = "pk_test_eopd_qr_integration";
process.env.PAYMONGO_WEBHOOK_SECRET = "whsec_eopd_qr_integration";

const [{ app }, { env }, { prisma }, { ensureSystemRoles }] =
  await Promise.all([
    import("../../src/app.js"),
    import("../../src/config/env.js"),
    import("../../src/config/prisma.js"),
    import("../../src/services/roleService.js"),
  ]);

const stamp = Date.now().toString().slice(-8);
const password = "SecretaryQr123!";
const originalFetch = globalThis.fetch;
const paymentIntents = new Map();
let paymentIntentCreates = 0;
let paymentMethodCreates = 0;
let paymentMethodAttaches = 0;
let paymentIntentCancels = 0;

let server;
let baseUrl;
let patientUserId;
let patientId;
let doctorUserId;
let doctorId;
let otherDoctorUserId;
let otherDoctorId;
let secretaryUserId;
let otherSecretaryUserId;
const appointmentIds = [];
const paymentIds = [];

function gatewayResponse(data, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function gatewayError(message, status = 500) {
  return new Response(
    JSON.stringify({ errors: [{ detail: message }] }),
    {
      status,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function requestBody(options) {
  return options?.body ? JSON.parse(String(options.body)) : {};
}

globalThis.fetch = async (input, options = {}) => {
  const target = typeof input === "string" ? input : input.url;
  if (!target.startsWith(env.PAYMONGO_API_BASE_URL)) {
    return originalFetch(input, options);
  }

  const path = target.slice(env.PAYMONGO_API_BASE_URL.length);
  const method = String(options.method ?? "GET").toUpperCase();

  if (path === "/payment_intents" && method === "POST") {
    paymentIntentCreates += 1;
    const body = requestBody(options);
    const id = `pi_qr_${stamp}_${paymentIntentCreates}`;
    const intent = {
      id,
      type: "payment_intent",
      attributes: {
        ...body.data.attributes,
        client_key: `${id}_client_key`,
        status: "awaiting_payment_method",
      },
    };
    paymentIntents.set(id, intent);
    return gatewayResponse(intent);
  }

  if (path === "/payment_methods" && method === "POST") {
    paymentMethodCreates += 1;
    const body = requestBody(options);
    return gatewayResponse({
      id: `pm_qr_${stamp}_${paymentMethodCreates}`,
      type: "payment_method",
      attributes: body.data.attributes,
    });
  }

  const attachMatch = path.match(/^\/payment_intents\/([^/]+)\/attach$/);
  if (attachMatch && method === "POST") {
    paymentMethodAttaches += 1;
    const intent = paymentIntents.get(attachMatch[1]);
    if (!intent) {
      return gatewayError("Payment intent not found.", 404);
    }

    intent.attributes.status = "awaiting_next_action";
    intent.attributes.next_action = {
      code: {
        image_url:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      },
      type: "display_qr_image",
    };
    return gatewayResponse(intent);
  }

  const cancelMatch = path.match(/^\/payment_intents\/([^/]+)\/cancel$/);
  if (cancelMatch && method === "POST") {
    paymentIntentCancels += 1;
    const intent = paymentIntents.get(cancelMatch[1]);
    if (!intent) {
      return gatewayError("Payment intent not found.", 404);
    }

    intent.attributes.status = "cancelled";
    return gatewayResponse(intent);
  }

  const intentMatch = path.match(/^\/payment_intents\/([^/]+)$/);
  if (intentMatch && method === "GET") {
    const intent = paymentIntents.get(intentMatch[1]);
    return intent
      ? gatewayResponse(intent)
      : gatewayError("Payment intent not found.", 404);
  }

  return gatewayError(`Unexpected PayMongo request: ${method} ${path}`);
};

async function request(path, options = {}) {
  const response = await originalFetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }

  return body;
}

async function createAppointment(startTime, endTime) {
  const appointment = await prisma.appointment.create({
    data: {
      patientId,
      doctorId,
      appointmentDate: new Date("2026-09-12T00:00:00.000Z"),
      startTime,
      endTime,
      reasonForVisit: "QR payment integration test",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUserId,
      completedAt: new Date(),
    },
  });
  appointmentIds.push(appointment.id);
  return appointment;
}

async function createPostedPayment(appointmentId, amount) {
  const payment = await prisma.paymentRecord.create({
    data: {
      appointmentId,
      subtotal: amount,
      totalDiscount: 0,
      amountDue: amount,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      isPosted: true,
      recordedById: secretaryUserId,
      lineItems: {
        create: {
          label: "OPD consultation",
          amount,
          sortOrder: 0,
        },
      },
    },
  });
  paymentIds.push(payment.id);
  return payment;
}

async function sendPayMongoWebhook(payload) {
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = crypto
    .createHmac("sha256", process.env.PAYMONGO_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const response = await originalFetch(`${baseUrl}/webhooks/paymongo`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Paymongo-Signature": `t=${timestamp},te=${signature}`,
    },
    body: rawBody,
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }
  return body;
}

try {
  await ensureSystemRoles();
  const [patientRole, doctorRole, secretaryRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
  ]);
  const passwordHash = await hash(password, 4);

  const patientUser = await prisma.user.create({
    data: {
      email: `payment-qr-patient-${stamp}@eopd.test`,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "QR",
          lastName: "Patient",
          contactNumber: `0917${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1996-04-12T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  patientUserId = patientUser.id;
  patientId = patientUser.patient.id;

  const doctorUser = await prisma.user.create({
    data: {
      email: `payment-qr-doctor-${stamp}@eopd.test`,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "QR",
          lastName: "Doctor",
          contactNumber: `0918${stamp}`,
          licenseNumber: `QR-DOC-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-4",
        },
      },
    },
    include: { doctor: true },
  });
  doctorUserId = doctorUser.id;
  doctorId = doctorUser.doctor.id;

  const otherDoctorUser = await prisma.user.create({
    data: {
      email: `payment-qr-other-doctor-${stamp}@eopd.test`,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Other QR",
          lastName: "Doctor",
          contactNumber: `0919${stamp}`,
          licenseNumber: `QR-OTHER-${stamp}`,
          specialization: "Internal Medicine",
          roomNumber: "OPD-5",
        },
      },
    },
    include: { doctor: true },
  });
  otherDoctorUserId = otherDoctorUser.id;
  otherDoctorId = otherDoctorUser.doctor.id;

  const secretaryUser = await prisma.user.create({
    data: {
      email: `payment-qr-secretary-${stamp}@eopd.test`,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: doctorId,
          employeeNumber: `QR-SEC-${stamp}`,
          firstName: "QR",
          lastName: "Secretary",
          contactNumber: `0920${stamp}`,
        },
      },
    },
  });
  secretaryUserId = secretaryUser.id;

  const otherSecretaryUser = await prisma.user.create({
    data: {
      email: `payment-qr-other-secretary-${stamp}@eopd.test`,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: otherDoctorId,
          employeeNumber: `QR-OTHER-SEC-${stamp}`,
          firstName: "Other QR",
          lastName: "Secretary",
          contactNumber: `0921${stamp}`,
        },
      },
    },
  });
  otherSecretaryUserId = otherSecretaryUser.id;

  const firstAppointment = await createAppointment("09:00", "09:30");
  const secondAppointment = await createAppointment("10:00", "10:30");
  const thirdAppointment = await createAppointment("11:00", "11:30");
  const firstPayment = await createPostedPayment(firstAppointment.id, 125);
  const secondPayment = await createPostedPayment(secondAppointment.id, 240);
  const thirdPayment = await createPostedPayment(thirdAppointment.id, 375);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `payment-qr-secretary-${stamp}@eopd.test`,
      password,
    }),
  });
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };
  const otherSecretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `payment-qr-other-secretary-${stamp}@eopd.test`,
      password,
    }),
  });
  const otherSecretaryHeaders = {
    Authorization: `Bearer ${otherSecretaryLogin.accessToken}`,
  };
  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: `payment-qr-patient-${stamp}@eopd.test`,
      password,
    }),
  });
  const patientHeaders = {
    Authorization: `Bearer ${patientLogin.accessToken}`,
  };

  await assert.rejects(
    request(`/doctor/payments/${firstPayment.id}/qr`, {
      method: "POST",
      headers: otherSecretaryHeaders,
    }),
    /404: Payment record not found\./,
  );

  const generated = await request(`/doctor/payments/${firstPayment.id}/qr`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  assert.equal(generated.qr.status, "pending");
  assert.equal(generated.qr.active, true);
  assert.equal(generated.qr.amount, 125);
  assert.match(generated.qr.imageUrl, /^data:image\/png;base64,/);
  assert.equal(generated.payment.paymentQr.active, true);
  assert.equal(generated.payment.method, "ONLINE");
  assert.equal(generated.payment.paymentProvider, "PayMongo QR Ph");
  assert.equal(paymentIntentCreates, 1);
  assert.equal(paymentMethodCreates, 1);
  assert.equal(paymentMethodAttaches, 1);

  const reopened = await request(`/doctor/payments/${firstPayment.id}/qr`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  assert.equal(reopened.qr.reused, true);
  assert.equal(reopened.qr.status, "pending");
  assert.equal(paymentIntentCreates, 1);
  assert.equal(paymentMethodCreates, 1);
  assert.equal(paymentMethodAttaches, 1);

  const patientPayments = await request("/patient/payments", {
    headers: patientHeaders,
  });
  const patientPendingQr = patientPayments.payments.find(
    (payment) => payment.id === firstPayment.id,
  );
  assert.equal(patientPendingQr.paymentQr.active, true);
  assert.equal(patientPendingQr.paymentQr.status, "pending");

  await assert.rejects(
    request(`/patient/payments/${firstPayment.id}/pay`, {
      method: "PATCH",
      headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    }),
    /409: A QR payment is already pending\./,
  );
  await assert.rejects(
    request(`/patient/payments/${firstPayment.id}/paymongo-checkout`, {
      method: "POST",
      headers: patientHeaders,
    }),
    /409: A secretary-generated QR payment is already pending/,
  );

  const persistedFirstPayment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: firstPayment.id },
  });
  const firstIntent = paymentIntents.get(
    persistedFirstPayment.paymongoPaymentIntentId,
  );
  firstIntent.attributes.status = "succeeded";
  firstIntent.attributes.payments = [
    {
      id: `pay_qr_${stamp}_1`,
      type: "payment",
      attributes: {
        amount: 12500,
        currency: "PHP",
        paid_at: Math.floor(Date.now() / 1000),
        payment_intent_id: firstIntent.id,
        source: { type: "qrph" },
        status: "paid",
      },
    },
  ];

  const paid = await request(`/doctor/payments/${firstPayment.id}/qr`, {
    headers: secretaryHeaders,
  });
  assert.equal(paid.qr.status, "paid");
  assert.equal(paid.qr.active, false);
  assert.equal(paid.payment.status, "VERIFIED");
  assert.equal(paid.payment.amountPaid, 125);
  assert.equal(paid.payment.method, "ONLINE");
  assert.equal(paid.payment.paymentProvider, "PayMongo QR Ph");

  const generatedSecond = await request(
    `/doctor/payments/${secondPayment.id}/qr`,
    {
      method: "POST",
      headers: secretaryHeaders,
    },
  );
  assert.equal(generatedSecond.qr.status, "pending");
  const persistedSecondPayment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: secondPayment.id },
  });
  const secondIntentId = persistedSecondPayment.paymongoPaymentIntentId;
  const firstSecondPaymentMethodId =
    persistedSecondPayment.paymongoQrPaymentMethodId;
  const secondIntent = paymentIntents.get(secondIntentId);
  secondIntent.attributes.status = "awaiting_payment_method";
  delete secondIntent.attributes.next_action;
  await prisma.paymentRecord.update({
    where: { id: secondPayment.id },
    data: {
      paymongoStatus: "expired",
      paymongoQrExpiresAt: new Date(Date.now() - 1_000),
    },
  });

  const regenerated = await request(
    `/doctor/payments/${secondPayment.id}/qr`,
    {
      method: "POST",
      headers: secretaryHeaders,
    },
  );
  assert.equal(regenerated.qr.status, "pending");
  assert.equal(regenerated.qr.reused, false);
  assert.equal(paymentIntentCreates, 2);
  assert.equal(paymentMethodCreates, 3);
  assert.equal(paymentMethodAttaches, 3);
  const regeneratedSecondPayment =
    await prisma.paymentRecord.findUniqueOrThrow({
      where: { id: secondPayment.id },
    });
  assert.equal(regeneratedSecondPayment.paymongoPaymentIntentId, secondIntentId);
  assert.notEqual(
    regeneratedSecondPayment.paymongoQrPaymentMethodId,
    firstSecondPaymentMethodId,
  );

  const revisedBill = await request(
    `/doctor/appointments/${secondAppointment.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "",
        subtotal: 260,
        totalDiscount: 0,
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
        lineItems: [],
      }),
    },
  );
  assert.equal(revisedBill.payment.amountDue, 260);
  assert.equal(revisedBill.payment.status, "UNPAID");
  assert.equal(revisedBill.payment.paymentQr, null);
  assert.equal(paymentIntentCancels, 1);
  assert.equal(paymentIntents.get(secondIntentId).attributes.status, "cancelled");

  await request(`/doctor/payments/${thirdPayment.id}/qr`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  const persistedThirdPayment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: thirdPayment.id },
  });
  const thirdPaymentId = `pay_qr_${stamp}_webhook`;
  const webhookPayload = {
    data: {
      id: `evt_qr_${stamp}_paid`,
      type: "event",
      attributes: {
        type: "payment.paid",
        data: {
          id: thirdPaymentId,
          type: "payment",
          attributes: {
            amount: 37500,
            currency: "PHP",
            paid_at: Math.floor(Date.now() / 1000),
            payment_intent_id: persistedThirdPayment.paymongoPaymentIntentId,
            source: { type: "qrph" },
            status: "paid",
          },
        },
      },
    },
  };
  const webhookResult = await sendPayMongoWebhook(webhookPayload);
  assert.equal(webhookResult.processed, true);
  assert.equal(webhookResult.paymentId, thirdPayment.id);

  const paidByWebhook = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: thirdPayment.id },
  });
  assert.equal(paidByWebhook.status, "VERIFIED");
  assert.equal(Number(paidByWebhook.amountPaid), 375);
  assert.equal(paidByWebhook.paymentProvider, "PayMongo QR Ph");
  assert.equal(paidByWebhook.externalReference, thirdPaymentId);

  const duplicateWebhookResult = await sendPayMongoWebhook(webhookPayload);
  assert.equal(duplicateWebhookResult.processed, true);
  assert.equal(duplicateWebhookResult.duplicate, true);
  const webhookNotifications = await prisma.notification.count({
    where: {
      appointmentId: thirdAppointment.id,
      title: "Online payment verified",
    },
  });
  assert.equal(webhookNotifications, 1);

  const auditActions = await prisma.auditTrail.findMany({
    where: {
      entityType: "PAYMENT",
      entityId: { in: paymentIds },
      action: {
        in: [
          "PAYMENT_QR_GENERATED",
          "PAYMENT_QR_REGENERATED",
          "PAYMENT_QR_SYNCED",
          "PAYMENT_QR_CANCELLED",
          "PAYMONGO_WEBHOOK_PROCESSED",
        ],
      },
    },
    select: { action: true },
  });
  const actions = new Set(auditActions.map((entry) => entry.action));
  assert.equal(actions.has("PAYMENT_QR_GENERATED"), true);
  assert.equal(actions.has("PAYMENT_QR_REGENERATED"), true);
  assert.equal(actions.has("PAYMENT_QR_SYNCED"), true);
  assert.equal(actions.has("PAYMENT_QR_CANCELLED"), true);
  assert.equal(actions.has("PAYMONGO_WEBHOOK_PROCESSED"), true);

  console.log(
    "Secretary QR generation, reuse, expiry regeneration, gateway confirmation, patient safeguards, and bill-edit cancellation are correct.",
  );
} finally {
  globalThis.fetch = originalFetch;

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (paymentIds.length > 0 || secretaryUserId) {
    await prisma.auditTrail.deleteMany({
      where: {
        OR: [
          ...(paymentIds.length > 0
            ? [{ entityId: { in: paymentIds } }]
            : []),
          ...(secretaryUserId ? [{ actorUserId: secretaryUserId }] : []),
        ],
      },
    });
  }

  if (appointmentIds.length > 0) {
    await prisma.appointment.deleteMany({
      where: { id: { in: appointmentIds } },
    });
  }

  for (const userId of [secretaryUserId, otherSecretaryUserId].filter(Boolean)) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  if (patientUserId) {
    await prisma.user.deleteMany({ where: { id: patientUserId } });
  }
  for (const userId of [doctorUserId, otherDoctorUserId].filter(Boolean)) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }

  await prisma.$disconnect();
}

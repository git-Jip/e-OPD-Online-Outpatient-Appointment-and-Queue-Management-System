import assert from "node:assert/strict";
import crypto from "node:crypto";
import { hash } from "bcryptjs";
import { withForcedAuditFailure } from "./support/posted-bill-audit-failure.js";

process.env.PAYMONGO_SECRET_KEY = "sk_test_eopd_qr_integration";
process.env.PAYMONGO_PUBLIC_KEY = "pk_test_eopd_qr_integration";
process.env.PAYMONGO_WEBHOOK_SECRET = "whsec_eopd_qr_integration";

const [{ app }, { env }, { prisma }, { ensureSystemRoles }, { archivePatient }] =
  await Promise.all([
    import("../../src/app.js"),
    import("../../src/config/env.js"),
    import("../../src/config/prisma.js"),
    import("../../src/services/roleService.js"),
    import("../../src/services/patientArchiveService.js"),
  ]);

const stamp = Date.now().toString().slice(-8);
const password = "SecretaryQr123!";
const originalFetch = globalThis.fetch;
const paymentIntents = new Map();
const checkoutSessions = new Map();
const checkoutsByKey = new Map();
const checkoutRequests = [];
let checkoutCreates = 0;
let loseCheckoutResponseOnce = false;
let failCheckoutStatusChecks = 0;
let timeoutCheckoutStatusChecks = 0;
let replayCheckoutBarrier = null;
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
const medicalRequestIds = [];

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

  if (path === "/checkout_sessions" && method === "POST") {
    const idempotencyKey = options.headers?.["Idempotency-Key"];
    checkoutRequests.push({
      body: requestBody(options),
      idempotencyKey,
    });
    if (checkoutsByKey.has(idempotencyKey)) {
      if (replayCheckoutBarrier) await replayCheckoutBarrier();
      return gatewayResponse(checkoutsByKey.get(idempotencyKey));
    }
    checkoutCreates += 1;
    const id = `cs_checkout_${stamp}_${checkoutCreates}`;
    const session = {
      id,
      type: "checkout_session",
      attributes: {
        checkout_url: `https://checkout.test/${id}`,
        status: "active",
        metadata: requestBody(options).data.attributes.metadata,
      },
    };
    checkoutSessions.set(id, session);
    checkoutsByKey.set(idempotencyKey, session);
    if (loseCheckoutResponseOnce) {
      loseCheckoutResponseOnce = false;
      throw new Error("Simulated lost checkout response");
    }
    return gatewayResponse(session);
  }
  const checkoutExpire = path.match(/^\/checkout_sessions\/([^/]+)\/expire$/);
  if (checkoutExpire && method === "POST") {
    if (timeoutCheckoutStatusChecks > 0) {
      timeoutCheckoutStatusChecks -= 1;
      throw new Error("Simulated checkout expiry timeout");
    }
    if (failCheckoutStatusChecks > 0) {
      failCheckoutStatusChecks -= 1;
      return gatewayError("Temporary gateway failure.", 503);
    }
    const session = checkoutSessions.get(checkoutExpire[1]);
    if (!session) return gatewayError("Checkout not found.", 404);
    if (session.attributes.status !== "active") {
      return gatewayError("Checkout cannot be expired.", 400);
    }
    session.attributes.status = "expired";
    return gatewayResponse(session);
  }
  const checkoutGet = path.match(/^\/checkout_sessions\/([^/]+)$/);
  if (checkoutGet && method === "GET") {
    if (timeoutCheckoutStatusChecks > 0) {
      timeoutCheckoutStatusChecks -= 1;
      throw new Error("Simulated checkout status timeout");
    }
    if (failCheckoutStatusChecks > 0) {
      failCheckoutStatusChecks -= 1;
      return gatewayError("Temporary gateway failure.", 503);
    }
    const session = checkoutSessions.get(checkoutGet[1]);
    return session ? gatewayResponse(session) : gatewayError("Checkout not found.", 404);
  }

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

  await prisma.paymentRecord.update({
    where: { id: thirdPayment.id },
    data: { status: "REJECTED" },
  });
  await prisma.paymentRecord.update({
    where: { id: secondPayment.id },
    data: { status: "REJECTED" },
  });
  await archivePatient(
    { actorUserId: secretaryUserId }, patientId, "Before QR on rejected bill",
  );
  await request(`/doctor/payments/${thirdPayment.id}/qr`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  const restoredArchive = await prisma.archive.findFirstOrThrow({
    where: { entityType: "PATIENT", entityId: patientId },
  });
  assert.ok(restoredArchive.restoredAt);
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "PATIENT_RESTORED", entityId: patientId },
    }),
    1,
  );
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

  const legacyAppointment = await createAppointment("12:00", "12:30");
  const legacyPayment = await createPostedPayment(legacyAppointment.id, 150);
  const legacySessionId = `cs_legacy_${stamp}`;
  await prisma.paymentRecord.update({
    where: { id: legacyPayment.id },
    data: {
      method: "ONLINE",
      paymentProvider: "PayMongo",
      paymongoCheckoutSessionId: legacySessionId,
      paymongoStatus: "active",
    },
  });
  await prisma.paymentCheckoutSession.create({
    data: {
      paymentId: legacyPayment.id,
      gatewaySessionId: legacySessionId,
      lifecycle: "LEGACY_UNVERIFIED",
    },
  });
  const legacyPayload = {
    data: {
      id: `evt_legacy_${stamp}`,
      type: "event",
      attributes: {
        type: "checkout_session.payment.paid",
        data: {
          id: legacySessionId,
          type: "checkout_session",
          attributes: {
            status: "paid",
            metadata: { payment_record_id: legacyPayment.id },
            payments: [{
              id: `pay_legacy_${stamp}`,
              attributes: {
                amount: 15000,
                currency: "PHP",
                paid_at: Math.floor(Date.now() / 1000),
                status: "paid",
                source: { type: "card" },
              },
            }],
          },
        },
      },
    },
  };
  assert.equal((await sendPayMongoWebhook(legacyPayload)).reconciliationRequired, true);
  assert.equal((await sendPayMongoWebhook(legacyPayload)).reconciliationRequired, true);
  const unchangedLegacyBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: legacyPayment.id },
  });
  assert.equal(unchangedLegacyBill.status, "UNPAID");
  assert.equal(Number(unchangedLegacyBill.amountPaid), 0);
  const legacyHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: legacySessionId },
  });
  assert.equal(legacyHistory.reconciliationStatus, "PENDING");
  assert.equal(legacyHistory.reconciliationReason, "LEGACY_AMOUNT_UNKNOWN");
  assert.equal(await prisma.auditTrail.count({
    where: {
      entityId: legacyPayment.id,
      action: "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED",
    },
  }), 1);

  const checkoutAppointment = await createAppointment("13:00", "13:30");
  const checkoutBill = await createPostedPayment(checkoutAppointment.id, 200);
  await prisma.paymentRecord.update({
    where: { id: checkoutBill.id },
    data: { amountDue: 150, totalDiscount: 50 },
  });
  const firstCheckout = await request(
    `/patient/payments/${checkoutBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  assert.equal(firstCheckout.checkout.checkoutUrl.includes("checkout.test"), true);
  assert.equal(checkoutRequests.at(-1).body.data.attributes.line_items.length, 1);
  assert.equal(checkoutRequests.at(-1).body.data.attributes.line_items[0].amount, 15000);
  assert.ok(checkoutRequests.at(-1).idempotencyKey);
  const firstHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: firstCheckout.checkout.checkoutSessionId },
  });
  assert.equal(firstHistory.expectedAmountCentavos, 15000);
  assert.equal(firstHistory.expectedCurrency, "PHP");
  assert.equal(firstHistory.billRevision, 1);
  assert.equal(firstHistory.lifecycle, "ACTIVE");
  assert.equal(new URL(checkoutRequests.at(-1).body.data.attributes.success_url)
    .searchParams.get("history"), firstHistory.id);
  const secondCheckout = await request(
    `/patient/payments/${checkoutBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  assert.notEqual(secondCheckout.checkout.checkoutSessionId, firstCheckout.checkout.checkoutSessionId);
  assert.equal(checkoutSessions.get(firstCheckout.checkout.checkoutSessionId).attributes.status, "expired");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: firstHistory.id },
  })).lifecycle, "EXPIRED");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).billRevision, 2);
  const cashSelection = {
    amountPaid: 0,
    method: "CASH",
    paymentProvider: "",
    externalReference: "",
  };
  await withForcedAuditFailure(prisma, "PAYMONGO_CHECKOUT_EXPIRED", async () => {
    await assert.rejects(
      request(`/patient/payments/${checkoutBill.id}/pay`, {
        method: "PATCH",
        headers: patientHeaders,
        body: JSON.stringify(cashSelection),
      }),
      /500:/,
    );
  });
  assert.equal(checkoutSessions.get(
    secondCheckout.checkout.checkoutSessionId,
  ).attributes.status, "expired");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: secondCheckout.checkout.checkoutSessionId },
  })).lifecycle, "ACTIVE");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).gatewayOperationKind, "EXPIRE_CHECKOUT");
  const beforeCashAuditFailure = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  });
  const notificationsBeforeCashFailure = await prisma.notification.count({
    where: { userId: patientUserId, title: "Pay onsite selected" },
  });
  await withForcedAuditFailure(prisma, "PATIENT_CASH_ONSITE_SELECTED", async () => {
    await assert.rejects(
      request(`/patient/payments/${checkoutBill.id}/pay`, {
        method: "PATCH",
        headers: patientHeaders,
        body: JSON.stringify(cashSelection),
      }),
      /500:/,
    );
  });
  const afterCashAuditFailure = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  });
  assert.equal(afterCashAuditFailure.method, beforeCashAuditFailure.method);
  assert.equal(afterCashAuditFailure.billRevision, beforeCashAuditFailure.billRevision);
  assert.equal(afterCashAuditFailure.paymongoCheckoutSessionId,
    beforeCashAuditFailure.paymongoCheckoutSessionId);
  assert.equal(afterCashAuditFailure.onsitePaymentRequestedAt, null);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: secondCheckout.checkout.checkoutSessionId },
  })).lifecycle, "EXPIRED");
  assert.equal(await prisma.notification.count({
    where: { userId: patientUserId, title: "Pay onsite selected" },
  }), notificationsBeforeCashFailure);
  assert.equal(await prisma.auditTrail.count({
    where: { entityId: checkoutBill.id, action: "PATIENT_CASH_ONSITE_SELECTED" },
  }), 0);
  const cashChoice = await request(`/patient/payments/${checkoutBill.id}/pay`, {
    method: "PATCH",
    headers: patientHeaders,
    body: JSON.stringify(cashSelection),
  });
  assert.equal(cashChoice.payment.method, "CASH");
  assert.equal(await prisma.auditTrail.count({
    where: { entityId: checkoutBill.id, action: "PATIENT_CASH_ONSITE_SELECTED" },
  }), 1);
  assert.equal(checkoutSessions.get(secondCheckout.checkout.checkoutSessionId).attributes.status, "expired");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).billRevision, 3);

  const createAuditAppointment = await createAppointment("13:45", "14:15");
  const createAuditBill = await createPostedPayment(createAuditAppointment.id, 125);
  const createsBeforeAuditFailure = checkoutCreates;
  await withForcedAuditFailure(prisma, "PAYMONGO_CHECKOUT_CREATED", async () => {
    await assert.rejects(
      request(`/patient/payments/${createAuditBill.id}/paymongo-checkout`, {
        method: "POST", headers: patientHeaders,
      }),
      /500:/,
    );
  });
  const preparingHistory = await prisma.paymentCheckoutSession.findFirstOrThrow({
    where: { paymentId: createAuditBill.id },
  });
  assert.equal(preparingHistory.lifecycle, "PREPARING");
  assert.equal(preparingHistory.gatewaySessionId, null);
  const blockedCreateBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: createAuditBill.id },
  });
  assert.equal(blockedCreateBill.paymongoCheckoutSessionId, null);
  assert.equal(blockedCreateBill.gatewayOperationKind, "CHECKOUT");
  assert.equal(checkoutCreates, createsBeforeAuditFailure + 1);
  const recoveredCreate = await request(
    `/patient/payments/${createAuditBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  assert.equal(recoveredCreate.checkout.checkoutSessionId,
    checkoutsByKey.get(preparingHistory.idempotencyKey).id);
  assert.equal(checkoutCreates, createsBeforeAuditFailure + 1);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: createAuditBill.id },
  })).gatewayOperationToken, null);

  const receivedAppointment = await createAppointment("14:15", "14:45");
  const receivedBill = await createPostedPayment(receivedAppointment.id, 140);
  const receivedCheckout = await request(
    `/patient/payments/${receivedBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const receivedPayment = await request(
    `/doctor/appointments/${receivedAppointment.id}/payment`,
    {
      method: "POST", headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "",
        subtotal: 140, totalDiscount: 0, amountPaid: 140,
        method: "CASH", paymentProvider: "", externalReference: "",
        lineItems: [],
      }),
    },
  );
  assert.equal(receivedPayment.payment.status, "VERIFIED");
  assert.equal(receivedPayment.payment.amountPaid, 140);
  assert.equal(checkoutSessions.get(
    receivedCheckout.checkout.checkoutSessionId,
  ).attributes.status, "expired");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: receivedCheckout.checkout.checkoutSessionId },
  })).lifecycle, "EXPIRED");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: receivedBill.id },
  })).paymongoCheckoutSessionId, null);

  const processingReceiptAppointment = await createAppointment("14:45", "15:15");
  const processingReceiptBill = await createPostedPayment(processingReceiptAppointment.id, 145);
  const processingReceiptCheckout = await request(
    `/patient/payments/${processingReceiptBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  checkoutSessions.get(processingReceiptCheckout.checkout.checkoutSessionId)
    .attributes.payment_intent = {
      id: `pi_receipt_processing_${stamp}`,
      attributes: { status: "processing" },
    };
  await assert.rejects(
    request(`/doctor/appointments/${processingReceiptAppointment.id}/payment`, {
      method: "POST", headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "",
        subtotal: 145, totalDiscount: 0, amountPaid: 145,
        method: "CASH", paymentProvider: "", externalReference: "",
        lineItems: [],
      }),
    }),
    /409:/,
  );
  const blockedReceipt = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: processingReceiptBill.id },
  });
  assert.equal(blockedReceipt.status, "UNPAID");
  assert.equal(Number(blockedReceipt.amountPaid), 0);
  assert.equal(blockedReceipt.paymongoCheckoutSessionId,
    processingReceiptCheckout.checkout.checkoutSessionId);
  const editCheckout = await request(
    `/patient/payments/${checkoutBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const editedCheckoutBill = await request(
    `/doctor/appointments/${checkoutAppointment.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "",
        subtotal: 180,
        totalDiscount: 0,
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
        lineItems: [],
      }),
    },
  );
  assert.equal(editedCheckoutBill.payment.amountDue, 180);
  assert.equal(checkoutSessions.get(editCheckout.checkout.checkoutSessionId).attributes.status, "expired");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).billRevision, 5);

  const latePayload = {
    data: {
      id: `evt_late_${stamp}`,
      type: "event",
      attributes: {
        type: "checkout_session.payment.paid",
        data: {
          id: editCheckout.checkout.checkoutSessionId,
          type: "checkout_session",
          attributes: {
            status: "paid",
            metadata: {},
            payments: [{
              id: `pay_late_${stamp}`,
              attributes: {
                amount: 15000,
                currency: "PHP",
                paid_at: Math.floor(Date.now() / 1000),
                status: "paid",
                source: { type: "card" },
              },
            }],
          },
        },
      },
    },
  };
  assert.equal((await sendPayMongoWebhook(latePayload)).reconciliationRequired, true);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).status, "UNPAID");
  await assert.rejects(
    request(`/doctor/appointments/${checkoutAppointment.id}/payment`, {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "",
        subtotal: 190,
        totalDiscount: 0,
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
        lineItems: [],
      }),
    }),
    /409: A checkout payment needs secretary reconciliation/,
  );
  const lateHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: editCheckout.checkout.checkoutSessionId },
  });
  const lateStatus = await request(
    `/patient/payments/${checkoutBill.id}/online-payment-sync`,
    {
      method: "POST",
      headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: lateHistory.id }),
    },
  );
  assert.equal(lateStatus.payment.status, "UNPAID");
  assert.equal(lateStatus.payment.reconciliationRequired, true);
  await assert.rejects(
    request(`/patient/payments/${checkoutBill.id}/online-payment-sync`, {
      method: "POST",
      headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: legacyHistory.id }),
    }),
    /404: Checkout not found for this payment/,
  );
  const historicalAppointment = await createAppointment("23:00", "23:30");
  const historicalBill = await createPostedPayment(historicalAppointment.id, 125);
  const historicalCheckout = await request(
    `/patient/payments/${historicalBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const historicalHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: historicalCheckout.checkout.checkoutSessionId },
  });
  const replacementCheckout = await request(
    `/patient/payments/${historicalBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const oldGatewaySession = checkoutSessions.get(
    historicalCheckout.checkout.checkoutSessionId,
  );
  oldGatewaySession.attributes.status = "paid";
  oldGatewaySession.attributes.payments = [{
    id: `pay_historical_sync_${stamp}`,
    attributes: {
      amount: 12500,
      currency: "PHP",
      paid_at: Math.floor(Date.now() / 1000),
      status: "paid",
      source: { type: "card" },
    },
  }];
  const historicalStatus = await request(
    `/patient/payments/${historicalBill.id}/online-payment-sync`,
    {
      method: "POST", headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: historicalHistory.id }),
    },
  );
  assert.equal(historicalStatus.payment.status, "UNPAID");
  assert.equal(historicalStatus.payment.reconciliationRequired, true);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: historicalHistory.id },
  })).reconciliationReason, "SUPERSEDED_OR_CHANGED_BILL");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: historicalBill.id },
  })).paymongoCheckoutSessionId, replacementCheckout.checkout.checkoutSessionId);
  const replacementHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: replacementCheckout.checkout.checkoutSessionId },
  });
  const replacementGatewaySession = checkoutSessions.get(
    replacementCheckout.checkout.checkoutSessionId,
  );
  replacementGatewaySession.attributes.status = "paid";
  replacementGatewaySession.attributes.payments = [{
    id: `pay_replacement_${stamp}`,
    attributes: {
      amount: 12500,
      currency: "PHP",
      paid_at: Math.floor(Date.now() / 1000),
      status: "paid",
      source: { type: "card" },
    },
  }];
  const replacementStatus = await request(
    `/patient/payments/${historicalBill.id}/online-payment-sync`,
    {
      method: "POST", headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: replacementHistory.id }),
    },
  );
  assert.equal(replacementStatus.payment.status, "VERIFIED");
  assert.equal(replacementStatus.payment.reconciliationRequired, false);
  const oldCheckoutAfterVerification = await request(
    `/patient/payments/${historicalBill.id}/online-payment-sync`,
    {
      method: "POST", headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: historicalHistory.id }),
    },
  );
  assert.equal(oldCheckoutAfterVerification.payment.status, "VERIFIED");
  assert.equal(oldCheckoutAfterVerification.payment.reconciliationRequired, true);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: historicalHistory.id },
  })).reconciliationStatus, "PENDING");
  const exceptions = await request("/doctor/payments/reconciliation", {
    headers: secretaryHeaders,
  });
  assert.equal(exceptions.exceptions.some((item) =>
    item.id === lateHistory.id && item.paidAmountCentavos === 15000), true);
  const lateException = exceptions.exceptions.find((item) => item.id === lateHistory.id);
  assert.ok(Date.parse(lateException.createdAt));
  assert.ok(Date.parse(lateException.paidAt));
  const otherExceptions = await request("/doctor/payments/reconciliation", {
    headers: otherSecretaryHeaders,
  });
  assert.equal(otherExceptions.exceptions.length, 0);
  const reviewPath = `/doctor/payments/reconciliation/${lateHistory.id}/review`;
  await assert.rejects(
    request(reviewPath, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({ note: "   " }),
    }),
    /400: Please check the submitted information/,
  );
  await assert.rejects(
    request(reviewPath, {
      method: "PATCH", headers: otherSecretaryHeaders,
      body: JSON.stringify({ note: "Handled" }),
    }),
    /404: Checkout reconciliation item not found/,
  );
  await withForcedAuditFailure(prisma, "PAYMONGO_CHECKOUT_EXCEPTION_REVIEWED", async () => {
    await assert.rejects(
      request(reviewPath, {
        method: "PATCH", headers: secretaryHeaders,
        body: JSON.stringify({ note: "External ledger checked" }),
      }),
      /500:/,
    );
  });
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: lateHistory.id },
  })).reconciliationStatus, "PENDING");
  await request(reviewPath, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "External ledger checked; no bill credit in e-OPD." }),
  });
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: lateHistory.id },
  })).reconciliationStatus, "REVIEWED");
  await assert.rejects(
    request(reviewPath, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({ note: "Repeated" }),
    }),
    /409: This checkout has already been reviewed/,
  );
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: checkoutBill.id },
  })).amountDue.toString(), "180");
  const resumedBill = await request(
    `/doctor/appointments/${checkoutAppointment.id}/payment`,
    {
      method: "POST", headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: "", subtotal: 190, totalDiscount: 0,
        amountPaid: 0, method: "CASH", paymentProvider: "",
        externalReference: "", lineItems: [],
      }),
    },
  );
  assert.equal(resumedBill.payment.amountDue, 190);

  const exactAppointment = await createAppointment("14:00", "14:30");
  const exactBill = await createPostedPayment(exactAppointment.id, 130);
  const exactCheckout = await request(`/patient/payments/${exactBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  const staleQrFailure = {
    data: {
      id: `evt_stale_qr_${stamp}`,
      type: "event",
      attributes: {
        type: "payment.failed",
        data: {
          id: `pay_stale_qr_${stamp}`,
          type: "payment",
          attributes: {
            payment_intent_id: `pi_stale_${stamp}`,
            metadata: { payment_record_id: exactBill.id },
            status: "failed",
          },
        },
      },
    },
  };
  assert.equal((await sendPayMongoWebhook(staleQrFailure)).processed, false);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: exactBill.id },
  })).paymongoStatus, "active");
  const exactPayload = {
    data: {
      id: `evt_exact_${stamp}`,
      type: "event",
      attributes: {
        type: "checkout_session.payment.paid",
        data: {
          id: exactCheckout.checkout.checkoutSessionId,
          type: "checkout_session",
          attributes: {
            status: "paid",
            metadata: { payment_record_id: exactBill.id },
            payments: [{
              id: `pay_exact_${stamp}`,
              attributes: {
                amount: 13000,
                currency: "PHP",
                paid_at: Math.floor(Date.now() / 1000),
                status: "paid",
                source: { type: "card" },
              },
            }],
          },
        },
      },
    },
  };
  const invalidSignatureResponse = await originalFetch(`${baseUrl}/webhooks/paymongo`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Paymongo-Signature": `t=${Math.floor(Date.now() / 1000)},te=${"0".repeat(64)}`,
    },
    body: JSON.stringify(exactPayload),
  });
  assert.equal(invalidSignatureResponse.status, 401);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: exactBill.id },
  })).status, "UNPAID");
  assert.equal(await prisma.paymentCheckoutSession.count({
    where: {
      gatewaySessionId: exactCheckout.checkout.checkoutSessionId,
      gatewayEventId: exactPayload.data.id,
    },
  }), 0);
  assert.equal((await sendPayMongoWebhook(exactPayload)).processed, true);
  assert.equal((await sendPayMongoWebhook(exactPayload)).duplicate, true);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: exactBill.id },
  })).status, "VERIFIED");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: exactCheckout.checkout.checkoutSessionId },
  })).lifecycle, "PAID");
  assert.equal(await prisma.notification.count({
    where: { appointmentId: exactAppointment.id, title: "Online payment verified" },
  }), 1);

  const concurrentPaidAppointment = await createAppointment("20:00", "20:30");
  const concurrentPaidBill = await createPostedPayment(concurrentPaidAppointment.id, 125);
  const concurrentPaidCheckout = await request(
    `/patient/payments/${concurrentPaidBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const concurrentPaidSession = checkoutSessions.get(
    concurrentPaidCheckout.checkout.checkoutSessionId,
  );
  const concurrentPaidPayload = structuredClone(exactPayload);
  concurrentPaidPayload.data.id = `evt_concurrent_${stamp}`;
  concurrentPaidPayload.data.attributes.data.id = concurrentPaidSession.id;
  concurrentPaidPayload.data.attributes.data.attributes.metadata =
    concurrentPaidSession.attributes.metadata;
  concurrentPaidPayload.data.attributes.data.attributes.payments[0].id =
    `pay_concurrent_${stamp}`;
  concurrentPaidPayload.data.attributes.data.attributes.payments[0].attributes.amount = 12500;
  concurrentPaidSession.attributes.status = "paid";
  concurrentPaidSession.attributes.payments =
    structuredClone(concurrentPaidPayload.data.attributes.data.attributes.payments);
  await Promise.all([
    sendPayMongoWebhook(concurrentPaidPayload),
    request(`/patient/payments/${concurrentPaidBill.id}/online-payment-sync`, {
      method: "POST", headers: patientHeaders,
    }),
  ]);
  const concurrentPaidSaved = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: concurrentPaidBill.id },
  });
  assert.equal(concurrentPaidSaved.status, "VERIFIED");
  assert.equal(Number(concurrentPaidSaved.amountPaid), 125);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: concurrentPaidSession.id },
  })).lifecycle, "PAID");
  assert.equal(await prisma.notification.count({
    where: {
      appointmentId: concurrentPaidAppointment.id,
      title: "Online payment verified",
    },
  }), 1);

  const exactHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: exactCheckout.checkout.checkoutSessionId },
  });
  const conflictingPayload = structuredClone(exactPayload);
  conflictingPayload.data.id = `evt_conflicting_session_${stamp}`;
  conflictingPayload.data.attributes.data.id = `cs_conflicting_${stamp}`;
  conflictingPayload.data.attributes.data.attributes.metadata = {
    payment_record_id: exactBill.id,
    checkout_history_id: exactHistory.id,
  };
  conflictingPayload.data.attributes.data.attributes.payments[0].id =
    `pay_conflicting_${stamp}`;
  assert.equal((await sendPayMongoWebhook(conflictingPayload)).processed, false);
  const unchangedExactHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: exactHistory.id },
  });
  assert.equal(unchangedExactHistory.lifecycle, "PAID");
  assert.equal(unchangedExactHistory.gatewayPaymentId, exactHistory.gatewayPaymentId);

  const unidentifiedAppointment = await createAppointment("14:30", "15:00");
  const unidentifiedBill = await createPostedPayment(unidentifiedAppointment.id, 130);
  const unidentifiedCheckout = await request(
    `/patient/payments/${unidentifiedBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const unidentifiedPayload = structuredClone(exactPayload);
  unidentifiedPayload.data.id = `evt_no_payment_id_${stamp}`;
  unidentifiedPayload.data.attributes.data.id =
    unidentifiedCheckout.checkout.checkoutSessionId;
  unidentifiedPayload.data.attributes.data.attributes.metadata.payment_record_id =
    unidentifiedBill.id;
  delete unidentifiedPayload.data.attributes.data.attributes.payments[0].id;
  assert.equal((await sendPayMongoWebhook(unidentifiedPayload)).reconciliationRequired, true);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: unidentifiedBill.id },
  })).status, "UNPAID");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: unidentifiedCheckout.checkout.checkoutSessionId },
  })).reconciliationReason, "GATEWAY_PAYMENT_ID_MISSING");
  const unidentifiedHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: unidentifiedCheckout.checkout.checkoutSessionId },
  });
  await request(`/doctor/payments/reconciliation/${unidentifiedHistory.id}/review`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Handled unidentified gateway payment outside e-OPD." }),
  });
  const identifiedAfterReview = structuredClone(unidentifiedPayload);
  identifiedAfterReview.data.id = `evt_id_after_review_${stamp}`;
  identifiedAfterReview.data.attributes.data.attributes.payments[0].id =
    `pay_id_after_review_${stamp}`;
  assert.equal((await sendPayMongoWebhook(identifiedAfterReview)).reconciliationRequired, true);
  const identifiedAfterReviewHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: unidentifiedHistory.id },
  });
  assert.equal(identifiedAfterReviewHistory.reconciliationStatus, "PENDING");
  assert.equal(identifiedAfterReviewHistory.reconciliationReason,
    "NEW_PAYMENT_EVIDENCE_AFTER_REVIEW");
  assert.equal(identifiedAfterReviewHistory.gatewayPaymentId,
    `pay_id_after_review_${stamp}`);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: unidentifiedBill.id },
  })).status, "UNPAID");

  for (const scenario of [
    { mode: "status", start: "23:30", end: "23:45" },
    { mode: "webhook", start: "23:45", end: "23:59" },
    { mode: "status-after-review", start: "22:45", end: "23:00" },
  ]) {
    const appointment = await createAppointment(scenario.start, scenario.end);
    const bill = await createPostedPayment(appointment.id, 130);
    const checkout = await request(`/patient/payments/${bill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    });
    const history = await prisma.paymentCheckoutSession.findUniqueOrThrow({
      where: { gatewaySessionId: checkout.checkout.checkoutSessionId },
    });
    const gatewaySession = checkoutSessions.get(checkout.checkout.checkoutSessionId);
    gatewaySession.attributes.status = "paid";
    gatewaySession.attributes.payments = [{
      attributes: {
        amount: 13000,
        currency: "PHP",
        paid_at: Math.floor(Date.now() / 1000),
        status: "paid",
        source: { type: "card" },
      },
    }];
    const syncPath = `/patient/payments/${bill.id}/online-payment-sync`;
    const syncOptions = {
      method: "POST", headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: history.id }),
    };
    const incomplete = await request(syncPath, syncOptions);
    assert.equal(incomplete.payment.status, "UNPAID");
    assert.equal(incomplete.payment.reconciliationRequired, true);
    assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
      where: { id: history.id },
    })).reconciliationReason, "GATEWAY_PAYMENT_ID_MISSING");

    if (scenario.mode === "status-after-review") {
      await request(`/doctor/payments/reconciliation/${history.id}/review`, {
        method: "PATCH", headers: secretaryHeaders,
        body: JSON.stringify({ note: "Handled missing gateway payment ID outside e-OPD." }),
      });
      const reviewed = await request(syncPath, syncOptions);
      assert.equal(reviewed.payment.status, "UNPAID");
      assert.equal(reviewed.payment.checkoutReviewCompleted, true);
      assert.equal(reviewed.payment.reconciliationRequired, false);
    }

    const gatewayPaymentId = `pay_recovered_${scenario.mode}_${stamp}`;
    gatewaySession.attributes.payments[0].id = gatewayPaymentId;
    if (scenario.mode !== "webhook") {
      await request(syncPath, syncOptions);
    } else {
      const completePayload = structuredClone(exactPayload);
      completePayload.data.id = `evt_recovered_${stamp}`;
      completePayload.data.attributes.data.id = checkout.checkout.checkoutSessionId;
      completePayload.data.attributes.data.attributes.metadata =
        gatewaySession.attributes.metadata;
      completePayload.data.attributes.data.attributes.payments =
        gatewaySession.attributes.payments;
      await sendPayMongoWebhook(completePayload);
    }
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
      where: { id: bill.id },
    })).status, scenario.mode === "status-after-review" ? "UNPAID" : "VERIFIED");
    const recoveredHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
      where: { id: history.id },
    });
    assert.equal(recoveredHistory.lifecycle,
      scenario.mode === "status-after-review" ? "PAID_EXCEPTION" : "PAID");
    assert.equal(recoveredHistory.gatewayPaymentId, gatewayPaymentId);
    assert.equal(recoveredHistory.reconciliationStatus,
      scenario.mode === "status-after-review" ? "PENDING" : null);
    if (scenario.mode === "status-after-review") {
      assert.equal(recoveredHistory.reconciliationReason,
        "NEW_PAYMENT_EVIDENCE_AFTER_REVIEW");
    }
    assert.equal(await prisma.notification.count({
      where: { appointmentId: appointment.id, title: "Online payment verified" },
    }), scenario.mode === "status-after-review" ? 0 : 1);
  }

  for (const scenario of [
    { name: "low", start: "21:00", end: "21:30", amount: 9000, currency: "PHP" },
    { name: "currency", start: "21:30", end: "22:00", amount: 10000, currency: "USD" },
  ]) {
    const appointment = await createAppointment(scenario.start, scenario.end);
    const bill = await createPostedPayment(appointment.id, 100);
    const checkout = await request(`/patient/payments/${bill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    });
    const payload = structuredClone(exactPayload);
    payload.data.id = `evt_${scenario.name}_${stamp}`;
    payload.data.attributes.data.id = checkout.checkout.checkoutSessionId;
    payload.data.attributes.data.attributes.metadata.payment_record_id = bill.id;
    payload.data.attributes.data.attributes.payments[0].id =
      `pay_${scenario.name}_${stamp}`;
    payload.data.attributes.data.attributes.payments[0].attributes.amount = scenario.amount;
    payload.data.attributes.data.attributes.payments[0].attributes.currency = scenario.currency;
    assert.equal((await sendPayMongoWebhook(payload)).reconciliationRequired, true);
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
      where: { id: bill.id },
    })).status, "UNPAID");
    assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({
      where: { id: bill.id },
    })).amountPaid), 0);
    const mismatchHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
      where: { gatewaySessionId: checkout.checkout.checkoutSessionId },
    });
    assert.equal(mismatchHistory.reconciliationReason, "AMOUNT_OR_CURRENCY_MISMATCH");
    assert.equal(mismatchHistory.reconciliationStatus, "PENDING");
    assert.equal(mismatchHistory.paidAmountCentavos, scenario.amount);
    assert.equal(mismatchHistory.paidCurrency, scenario.currency);
  }

  const raceAppointment = await createAppointment("22:00", "22:30");
  const raceBill = await createPostedPayment(raceAppointment.id, 130);
  const raceCheckout = await request(`/patient/payments/${raceBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  const raceHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: raceCheckout.checkout.checkoutSessionId },
  });
  const racePayload = structuredClone(exactPayload);
  racePayload.data.id = `evt_race_${stamp}`;
  racePayload.data.attributes.data.id = raceCheckout.checkout.checkoutSessionId;
  racePayload.data.attributes.data.attributes.metadata.payment_record_id = raceBill.id;
  racePayload.data.attributes.data.attributes.payments[0].id = `pay_race_${stamp}`;
  const invalidSignature = await originalFetch(`${baseUrl}/webhooks/paymongo`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Paymongo-Signature": "t=1,te=invalid",
    },
    body: JSON.stringify(racePayload),
  });
  assert.equal(invalidSignature.status, 401);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: raceBill.id },
  })).status, "UNPAID");
  const raceSession = checkoutSessions.get(raceCheckout.checkout.checkoutSessionId);
  raceSession.attributes.status = "paid";
  raceSession.attributes.payments =
    racePayload.data.attributes.data.attributes.payments;
  const [raceWebhook, raceSync] = await Promise.all([
    sendPayMongoWebhook(racePayload),
    request(`/patient/payments/${raceBill.id}/online-payment-sync`, {
      method: "POST", headers: patientHeaders,
      body: JSON.stringify({ checkoutHistoryId: raceHistory.id }),
    }),
  ]);
  assert.equal(raceWebhook.processed, true);
  assert.equal(raceSync.payment.status, "VERIFIED");
  assert.equal(await prisma.notification.count({
    where: { appointmentId: raceAppointment.id, title: "Online payment verified" },
  }), 1);
  assert.equal(await prisma.auditTrail.count({
    where: {
      entityId: raceBill.id,
      action: { in: ["PAYMONGO_WEBHOOK_PROCESSED", "PAYMONGO_CHECKOUT_SYNCED"] },
    },
  }), 1);

  const auditAppointment = await createAppointment("22:30", "23:00");
  const auditBill = await createPostedPayment(auditAppointment.id, 130);
  const auditCheckout = await request(`/patient/payments/${auditBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  const auditPayload = structuredClone(exactPayload);
  auditPayload.data.id = `evt_paid_audit_${stamp}`;
  auditPayload.data.attributes.data.id = auditCheckout.checkout.checkoutSessionId;
  auditPayload.data.attributes.data.attributes.metadata.payment_record_id = auditBill.id;
  auditPayload.data.attributes.data.attributes.payments[0].id = `pay_paid_audit_${stamp}`;
  await withForcedAuditFailure(prisma, "PAYMONGO_WEBHOOK_PROCESSED", async () => {
    await assert.rejects(sendPayMongoWebhook(auditPayload), /500:/);
  });
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: auditBill.id },
  })).status, "UNPAID");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: auditCheckout.checkout.checkoutSessionId },
  })).lifecycle, "ACTIVE");
  assert.equal(await prisma.notification.count({
    where: { appointmentId: auditAppointment.id, title: "Online payment verified" },
  }), 0);
  assert.equal((await sendPayMongoWebhook(auditPayload)).processed, true);
  assert.equal(await prisma.notification.count({
    where: { appointmentId: auditAppointment.id, title: "Online payment verified" },
  }), 1);

  const mismatchAppointment = await createAppointment("15:00", "15:30");
  const mismatchBill = await createPostedPayment(mismatchAppointment.id, 100);
  const mismatchCheckout = await request(`/patient/payments/${mismatchBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  const mismatchPayload = structuredClone(exactPayload);
  mismatchPayload.data.id = `evt_mismatch_${stamp}`;
  mismatchPayload.data.attributes.data.id = mismatchCheckout.checkout.checkoutSessionId;
  mismatchPayload.data.attributes.data.attributes.metadata.payment_record_id = mismatchBill.id;
  mismatchPayload.data.attributes.data.attributes.payments[0].id = `pay_mismatch_${stamp}`;
  mismatchPayload.data.attributes.data.attributes.payments[0].attributes.amount = 12000;
  assert.equal((await sendPayMongoWebhook(mismatchPayload)).reconciliationRequired, true);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: mismatchBill.id },
  })).status, "UNPAID");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: mismatchCheckout.checkout.checkoutSessionId },
  })).reconciliationReason, "AMOUNT_OR_CURRENCY_MISMATCH");
  const mismatchHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: mismatchCheckout.checkout.checkoutSessionId },
  });
  checkoutSessions.get(mismatchCheckout.checkout.checkoutSessionId).attributes.status = "paid";
  await request(`/doctor/payments/reconciliation/${mismatchHistory.id}/review`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Gateway payment reviewed and handled outside e-OPD." }),
  });
  assert.equal((await sendPayMongoWebhook(mismatchPayload)).duplicate, true);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: mismatchHistory.id },
  })).reconciliationStatus, "REVIEWED");
  const afterReviewCash = await request(`/patient/payments/${mismatchBill.id}/pay`, {
    method: "PATCH", headers: patientHeaders,
    body: JSON.stringify({
      amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
    }),
  });
  assert.equal(afterReviewCash.payment.method, "CASH");

  const retryAppointment = await createAppointment("16:00", "16:30");
  const retryBill = await createPostedPayment(retryAppointment.id, 90);
  loseCheckoutResponseOnce = true;
  const beforeRetryCreates = checkoutCreates;
  await assert.rejects(
    request(`/patient/payments/${retryBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /500:/,
  );
  const preparing = await prisma.paymentCheckoutSession.findMany({
    where: { paymentId: retryBill.id },
  });
  assert.equal(preparing.length, 1);
  assert.equal(preparing[0].lifecycle, "PREPARING");
  assert.ok(preparing[0].requestPayload);
  let releaseReplay;
  const replayGate = new Promise((resolve) => { releaseReplay = resolve; });
  let replayCount = 0;
  replayCheckoutBarrier = async () => {
    replayCount += 1;
    if (replayCount === 2) releaseReplay();
    await replayGate;
  };
  const replayTimeout = setTimeout(releaseReplay, 5000);
  let retried;
  let concurrentRetry;
  try {
    [retried, concurrentRetry] = await Promise.all([
      request(`/patient/payments/${retryBill.id}/paymongo-checkout`, {
        method: "POST", headers: patientHeaders,
      }),
      request(`/patient/payments/${retryBill.id}/paymongo-checkout`, {
        method: "POST", headers: patientHeaders,
      }),
    ]);
  } finally {
    clearTimeout(replayTimeout);
    replayCheckoutBarrier = null;
  }
  assert.equal(replayCount, 2);
  assert.equal(retried.checkout.checkoutSessionId,
    concurrentRetry.checkout.checkoutSessionId);
  assert.equal(checkoutSessions.get(retried.checkout.checkoutSessionId).attributes.status,
    "active");
  assert.equal(checkoutCreates, beforeRetryCreates + 1);
  assert.equal(checkoutRequests.at(-3).idempotencyKey, checkoutRequests.at(-1).idempotencyKey);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: preparing[0].id },
  })).gatewaySessionId, retried.checkout.checkoutSessionId);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: retryBill.id },
  })).gatewayOperationToken, null);

  const savedAppointment = await createAppointment("16:30", "17:00");
  const savedBill = await createPostedPayment(savedAppointment.id, 75);
  const savedCheckout = await request(`/patient/payments/${savedBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  const savedHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: savedCheckout.checkout.checkoutSessionId },
  });
  await prisma.paymentCheckoutSession.update({
    where: { id: savedHistory.id },
    data: { lifecycle: "CREATED" },
  });
  await prisma.paymentRecord.update({
    where: { id: savedBill.id },
    data: {
      method: "CASH",
      paymongoCheckoutSessionId: null,
      paymongoCheckoutUrl: null,
      paymongoStatus: null,
      paymongoCheckoutCreatedAt: null,
      billRevision: 0,
      gatewayOperationToken: crypto.randomUUID(),
      gatewayOperationKind: "CHECKOUT",
      gatewayOperationStartedAt: new Date(),
    },
  });
  const beforeSavedRetry = checkoutCreates;
  const resumed = await request(`/patient/payments/${savedBill.id}/paymongo-checkout`, {
    method: "POST", headers: patientHeaders,
  });
  assert.equal(resumed.checkout.checkoutSessionId, savedCheckout.checkout.checkoutSessionId);
  assert.equal(checkoutCreates, beforeSavedRetry);
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: savedHistory.id },
  })).lifecycle, "ACTIVE");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: savedBill.id },
  })).gatewayOperationToken, null);

  const paidWhileReplacingAppointment = await createAppointment("17:00", "17:30");
  const paidWhileReplacingBill = await createPostedPayment(paidWhileReplacingAppointment.id, 80);
  const priorCheckout = await request(
    `/patient/payments/${paidWhileReplacingBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  checkoutSessions.get(priorCheckout.checkout.checkoutSessionId).attributes.status = "paid";
  await assert.rejects(
    request(`/patient/payments/${paidWhileReplacingBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /409: An online payment is paid or still in progress/,
  );
  const paidPriorHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: priorCheckout.checkout.checkoutSessionId },
  });
  assert.equal(paidPriorHistory.reconciliationStatus, "PENDING");
  assert.equal(paidPriorHistory.reconciliationReason, "PAID_DURING_CHECKOUT_CHANGE");
  await request(`/doctor/payments/reconciliation/${paidPriorHistory.id}/review`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Checked the late payment outside e-OPD." }),
  });
  const afterPaidPriorReview = await request(
    `/patient/payments/${paidWhileReplacingBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  assert.notEqual(afterPaidPriorReview.checkout.checkoutSessionId,
    priorCheckout.checkout.checkoutSessionId);

  const paidWhileRecoveringAppointment = await createAppointment("17:30", "18:00");
  const paidWhileRecoveringBill = await createPostedPayment(paidWhileRecoveringAppointment.id, 85);
  const recoveryCheckout = await request(
    `/patient/payments/${paidWhileRecoveringBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const recoveryHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: recoveryCheckout.checkout.checkoutSessionId },
  });
  await prisma.paymentCheckoutSession.update({
    where: { id: recoveryHistory.id },
    data: { lifecycle: "CREATED" },
  });
  await prisma.paymentRecord.update({
    where: { id: paidWhileRecoveringBill.id },
    data: {
      method: "CASH",
      paymongoCheckoutSessionId: null,
      paymongoCheckoutUrl: null,
      paymongoStatus: null,
      paymongoCheckoutCreatedAt: null,
      billRevision: 0,
      gatewayOperationToken: crypto.randomUUID(),
      gatewayOperationKind: "CHECKOUT",
      gatewayOperationStartedAt: new Date(),
    },
  });
  checkoutSessions.get(recoveryCheckout.checkout.checkoutSessionId).attributes.status = "paid";
  await assert.rejects(
    request(`/patient/payments/${paidWhileRecoveringBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /409: The saved checkout needs staff reconciliation/,
  );
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: recoveryHistory.id },
  })).reconciliationStatus, "PENDING");
  await request(`/doctor/payments/reconciliation/${recoveryHistory.id}/review`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Confirmed payment and handled it outside e-OPD." }),
  });
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidWhileRecoveringBill.id },
  })).gatewayOperationToken, null);

  const expiryRecoveryAppointment = await createAppointment("18:00", "18:30");
  const expiryRecoveryBill = await createPostedPayment(expiryRecoveryAppointment.id, 95);
  const expiryRecoveryCheckout = await request(
    `/patient/payments/${expiryRecoveryBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  timeoutCheckoutStatusChecks = 2;
  await assert.rejects(
    request(`/patient/payments/${expiryRecoveryBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
      }),
    }),
    /409: Online checkout state is uncertain/,
  );
  const timedOutBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: expiryRecoveryBill.id },
  });
  assert.equal(timedOutBill.method, "ONLINE");
  assert.equal(timedOutBill.status, "UNPAID");
  assert.equal(timedOutBill.gatewayOperationKind, "EXPIRE_CHECKOUT");
  assert.equal(checkoutSessions.get(
    expiryRecoveryCheckout.checkout.checkoutSessionId,
  ).attributes.status, "active");
  failCheckoutStatusChecks = 2;
  await assert.rejects(
    request(`/patient/payments/${expiryRecoveryBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
      }),
    }),
    /409: Online checkout state is uncertain/,
  );
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: expiryRecoveryBill.id },
  })).gatewayOperationKind, "EXPIRE_CHECKOUT");
  const recoveredCash = await request(`/patient/payments/${expiryRecoveryBill.id}/pay`, {
    method: "PATCH", headers: patientHeaders,
    body: JSON.stringify({
      amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
    }),
  });
  assert.equal(recoveredCash.payment.method, "CASH");
  assert.equal(checkoutSessions.get(
    expiryRecoveryCheckout.checkout.checkoutSessionId,
  ).attributes.status, "expired");

  const processingAppointment = await createAppointment("19:30", "20:00");
  const processingBill = await createPostedPayment(processingAppointment.id, 95);
  const processingCheckout = await request(
    `/patient/payments/${processingBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const processingSession = checkoutSessions.get(
    processingCheckout.checkout.checkoutSessionId,
  );
  processingSession.attributes.status = "processing";
  await assert.rejects(
    request(`/patient/payments/${processingBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
      }),
    }),
    /409: An online payment is paid or still in progress/,
  );
  const processingSaved = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: processingBill.id },
  });
  assert.equal(processingSaved.method, "ONLINE");
  assert.equal(processingSaved.status, "UNPAID");
  assert.equal(processingSaved.paymongoCheckoutSessionId, processingSession.id);
  assert.equal(processingSaved.gatewayOperationKind, "EXPIRE_CHECKOUT");
  assert.equal(processingSession.attributes.status, "processing");

  const paidDuringExpiryAppointment = await createAppointment("18:30", "19:00");
  const paidDuringExpiryBill = await createPostedPayment(paidDuringExpiryAppointment.id, 105);
  const paidDuringExpiryCheckout = await request(
    `/patient/payments/${paidDuringExpiryBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const paidSession = checkoutSessions.get(
    paidDuringExpiryCheckout.checkout.checkoutSessionId,
  );
  paidSession.attributes.status = "paid";
  paidSession.attributes.payments = [{
    id: `pay_during_expiry_${stamp}`,
    type: "payment",
    attributes: {
      status: "paid",
      amount: 10500,
      currency: "PHP",
      paid_at: Math.floor(Date.now() / 1000),
      source: { type: "gcash" },
    },
  }];
  await assert.rejects(
    request(`/patient/payments/${paidDuringExpiryBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
      }),
    }),
    /409:/,
  );
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidDuringExpiryBill.id },
  })).status, "VERIFIED");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: paidDuringExpiryCheckout.checkout.checkoutSessionId },
  })).lifecycle, "PAID");

  const expiredPaidAppointment = await createAppointment("01:00", "01:30");
  const expiredPaidBill = await createPostedPayment(expiredPaidAppointment.id, 110);
  const expiredPaidCheckout = await request(
    `/patient/payments/${expiredPaidBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const expiredPaidSession = checkoutSessions.get(
    expiredPaidCheckout.checkout.checkoutSessionId,
  );
  expiredPaidSession.attributes.status = "expired";
  expiredPaidSession.attributes.payments = [{
    id: `pay_expired_with_paid_evidence_${stamp}`,
    type: "payment",
    attributes: {
      status: "paid", amount: 11000, currency: "PHP",
      paid_at: Math.floor(Date.now() / 1000),
      source: { type: "gcash" },
    },
  }];
  await assert.rejects(
    request(`/patient/payments/${expiredPaidBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify(cashSelection),
    }),
    /409:/,
  );
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: expiredPaidBill.id },
  })).status, "VERIFIED");
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { gatewaySessionId: expiredPaidCheckout.checkout.checkoutSessionId },
  })).lifecycle, "PAID");

  const expiredProcessingAppointment = await createAppointment("01:30", "02:00");
  const expiredProcessingBill = await createPostedPayment(expiredProcessingAppointment.id, 112);
  const expiredProcessingCheckout = await request(
    `/patient/payments/${expiredProcessingBill.id}/paymongo-checkout`,
    { method: "POST", headers: patientHeaders },
  );
  const expiredProcessingSession = checkoutSessions.get(
    expiredProcessingCheckout.checkout.checkoutSessionId,
  );
  expiredProcessingSession.attributes.status = "expired";
  expiredProcessingSession.attributes.payment_intent = {
    id: `pi_processing_${stamp}`,
    attributes: { status: "processing" },
  };
  await assert.rejects(
    request(`/patient/payments/${expiredProcessingBill.id}/pay`, {
      method: "PATCH", headers: patientHeaders,
      body: JSON.stringify(cashSelection),
    }),
    /409:/,
  );
  const blockedProcessingBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: expiredProcessingBill.id },
  });
  assert.equal(blockedProcessingBill.method, "ONLINE");
  assert.equal(blockedProcessingBill.status, "UNPAID");
  assert.equal(blockedProcessingBill.paymongoCheckoutSessionId,
    expiredProcessingCheckout.checkout.checkoutSessionId);

  const uncertainAppointment = await createAppointment("19:00", "19:30");
  const uncertainBill = await createPostedPayment(uncertainAppointment.id, 115);
  loseCheckoutResponseOnce = true;
  await assert.rejects(
    request(`/patient/payments/${uncertainBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /500:/,
  );
  const uncertainHistory = await prisma.paymentCheckoutSession.findFirstOrThrow({
    where: { paymentId: uncertainBill.id },
  });
  await prisma.paymentCheckoutSession.update({
    where: { id: uncertainHistory.id },
    data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  });
  await assert.rejects(
    request(`/patient/payments/${uncertainBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /409: Checkout creation needs staff reconciliation/,
  );
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: uncertainHistory.id },
  })).reconciliationStatus, "PENDING");
  const uncertainExceptions = await request("/doctor/payments/reconciliation", {
    headers: secretaryHeaders,
  });
  const uncertainException = uncertainExceptions.exceptions.find(
    (item) => item.id === uncertainHistory.id,
  );
  assert.ok(Date.parse(uncertainException.createdAt));
  assert.equal(Number.isFinite(Date.parse(uncertainException.requestedAt)), true);
  assert.equal(uncertainException.paidAt, null);
  await assert.rejects(
    request(`/doctor/payments/reconciliation/${uncertainHistory.id}/review`, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({ note: "Checked the uncertain checkout outside e-OPD." }),
    }),
    /400: Enter the exact PayMongo checkout ID/,
  );
  const uncertainSession = checkoutsByKey.get(uncertainHistory.idempotencyKey);
  await assert.rejects(
    request(`/doctor/payments/reconciliation/${uncertainHistory.id}/review`, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({
        note: "Wrong checkout must not unlock the bill.",
        checkoutSessionId: savedCheckout.checkout.checkoutSessionId,
      }),
    }),
    /409: That PayMongo checkout does not match/,
  );
  await request(`/doctor/payments/reconciliation/${uncertainHistory.id}/review`, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({
      note: "Verified and expired the exact checkout in PayMongo.",
      checkoutSessionId: uncertainSession.id,
    }),
  });
  assert.equal(checkoutSessions.get(uncertainSession.id).attributes.status, "expired");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: uncertainBill.id },
  })).gatewayOperationToken, null);
  await request(`/patient/payments/${uncertainBill.id}/pay`, {
    method: "PATCH", headers: patientHeaders,
    body: JSON.stringify({
      amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
    }),
  });
  const paidUncertainAppointment = await createAppointment("00:00", "00:30");
  const paidUncertainBill = await createPostedPayment(paidUncertainAppointment.id, 117);
  loseCheckoutResponseOnce = true;
  await assert.rejects(
    request(`/patient/payments/${paidUncertainBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /500:/,
  );
  const paidUncertainHistory = await prisma.paymentCheckoutSession.findFirstOrThrow({
    where: { paymentId: paidUncertainBill.id },
  });
  await prisma.paymentCheckoutSession.update({
    where: { id: paidUncertainHistory.id },
    data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  });
  await assert.rejects(
    request(`/patient/payments/${paidUncertainBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /409: Checkout creation needs staff reconciliation/,
  );
  const paidUncertainSession = checkoutsByKey.get(paidUncertainHistory.idempotencyKey);
  paidUncertainSession.attributes.status = "paid";
  paidUncertainSession.attributes.payments = [{
    id: `pay_uncertain_confirmed_${stamp}`,
    attributes: {
      status: "paid", amount: 11700, currency: "PHP",
      paid_at: Math.floor(Date.now() / 1000),
      source: { type: "card" },
    },
  }];
  const paidUncertainReviewPath =
    `/doctor/payments/reconciliation/${paidUncertainHistory.id}/review`;
  await withForcedAuditFailure(prisma, "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED", async () => {
    await assert.rejects(
      request(paidUncertainReviewPath, {
        method: "PATCH", headers: secretaryHeaders,
        body: JSON.stringify({
          note: "Paid lookup must roll back without an audit entry.",
          checkoutSessionId: paidUncertainSession.id,
        }),
      }),
      /500:/,
    );
  });
  const rolledBackPaidHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: paidUncertainHistory.id },
  });
  assert.equal(rolledBackPaidHistory.lifecycle, "PREPARING");
  assert.equal(rolledBackPaidHistory.reconciliationStatus, "PENDING");
  assert.equal(rolledBackPaidHistory.gatewayPaymentId, null);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidUncertainBill.id },
  })).status, "UNPAID");
  await assert.rejects(
    request(paidUncertainReviewPath, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({
        note: "Lookup found payment; outside-app resolution still needed.",
        checkoutSessionId: paidUncertainSession.id,
      }),
    }),
    /409: This checkout is paid\. Handle it outside e-OPD/,
  );
  const confirmedPaidHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: paidUncertainHistory.id },
  });
  assert.equal(confirmedPaidHistory.lifecycle, "PAID_EXCEPTION");
  assert.equal(confirmedPaidHistory.reconciliationStatus, "PENDING");
  assert.equal(confirmedPaidHistory.gatewayPaymentId,
    paidUncertainSession.attributes.payments[0].id);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidUncertainBill.id },
  })).status, "UNPAID");
  await request(paidUncertainReviewPath, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Confirmed funds and resolved outside e-OPD." }),
  });
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: paidUncertainHistory.id },
  })).reconciliationStatus, "REVIEWED");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidUncertainBill.id },
  })).gatewayOperationToken, null);
  await request(`/patient/payments/${paidUncertainBill.id}/pay`, {
    method: "PATCH", headers: patientHeaders,
    body: JSON.stringify({
      amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "",
    }),
  });
  const paidWithoutDetailsAppointment = await createAppointment("00:30", "01:00");
  const paidWithoutDetailsBill = await createPostedPayment(paidWithoutDetailsAppointment.id, 119);
  loseCheckoutResponseOnce = true;
  await assert.rejects(
    request(`/patient/payments/${paidWithoutDetailsBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /500:/,
  );
  const paidWithoutDetailsHistory = await prisma.paymentCheckoutSession.findFirstOrThrow({
    where: { paymentId: paidWithoutDetailsBill.id },
  });
  await prisma.paymentCheckoutSession.update({
    where: { id: paidWithoutDetailsHistory.id },
    data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  });
  await assert.rejects(
    request(`/patient/payments/${paidWithoutDetailsBill.id}/paymongo-checkout`, {
      method: "POST", headers: patientHeaders,
    }),
    /409: Checkout creation needs staff reconciliation/,
  );
  const paidWithoutDetailsSession = checkoutsByKey.get(
    paidWithoutDetailsHistory.idempotencyKey,
  );
  paidWithoutDetailsSession.attributes.status = "paid";
  const paidWithoutDetailsReviewPath =
    `/doctor/payments/reconciliation/${paidWithoutDetailsHistory.id}/review`;
  await assert.rejects(
    request(paidWithoutDetailsReviewPath, {
      method: "PATCH", headers: secretaryHeaders,
      body: JSON.stringify({
        note: "Paid checkout found; payment details need outside-app review.",
        checkoutSessionId: paidWithoutDetailsSession.id,
      }),
    }),
    /409: This checkout is paid\. Handle it outside e-OPD/,
  );
  const confirmedWithoutDetails = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: paidWithoutDetailsHistory.id },
  });
  assert.equal(confirmedWithoutDetails.lifecycle, "PAID_EXCEPTION");
  assert.equal(confirmedWithoutDetails.reconciliationStatus, "PENDING");
  assert.equal(confirmedWithoutDetails.gatewayPaymentId, null);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidWithoutDetailsBill.id },
  })).status, "UNPAID");
  await request(paidWithoutDetailsReviewPath, {
    method: "PATCH", headers: secretaryHeaders,
    body: JSON.stringify({ note: "Handled the reported payment outside e-OPD." }),
  });
  const laterCompletePayload = structuredClone(exactPayload);
  laterCompletePayload.data.id = `evt_later_complete_${stamp}`;
  laterCompletePayload.data.attributes.data.id = paidWithoutDetailsSession.id;
  laterCompletePayload.data.attributes.data.attributes.metadata = {
    payment_record_id: paidWithoutDetailsBill.id,
    checkout_history_id: paidWithoutDetailsHistory.id,
  };
  laterCompletePayload.data.attributes.data.attributes.payments[0].id =
    `pay_later_complete_${stamp}`;
  laterCompletePayload.data.attributes.data.attributes.payments[0].attributes.amount = 12000;
  assert.equal((await sendPayMongoWebhook(laterCompletePayload)).reconciliationRequired, true);
  const laterCompleteHistory = await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: paidWithoutDetailsHistory.id },
  });
  assert.equal(laterCompleteHistory.reconciliationStatus, "PENDING");
  assert.equal(laterCompleteHistory.reconciliationReason, "AMOUNT_OR_CURRENCY_MISMATCH");
  assert.equal(laterCompleteHistory.gatewayPaymentId, `pay_later_complete_${stamp}`);
  assert.equal(laterCompleteHistory.paidAmountCentavos, 12000);
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paidWithoutDetailsBill.id },
  })).status, "UNPAID");
  const uncertainLatePayload = {
    data: {
      id: `evt_uncertain_${stamp}`,
      type: "event",
      attributes: {
        type: "checkout_session.payment.paid",
        data: {
          id: uncertainSession.id,
          type: "checkout_session",
          attributes: {
            status: "paid",
            metadata: {
              payment_record_id: uncertainBill.id,
              checkout_history_id: uncertainHistory.id,
            },
            payments: [{
              id: `pay_uncertain_${stamp}`,
              type: "payment",
              attributes: {
                status: "paid", amount: 11500, currency: "PHP",
                paid_at: Math.floor(Date.now() / 1000),
                source: { type: "gcash" },
              },
            }],
          },
        },
      },
    },
  };
  const uncertainWebhookResult = await sendPayMongoWebhook(uncertainLatePayload);
  assert.equal(uncertainWebhookResult.reconciliationRequired, true,
    JSON.stringify(uncertainWebhookResult));
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: uncertainHistory.id },
  })).reconciliationStatus, "PENDING");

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

  const pageStamp = new Date(Date.now() + 60_000);
  const pageIds = Array.from({ length: 105 }, () => crypto.randomUUID());
  await prisma.paymentCheckoutSession.createMany({
    data: pageIds.map((id, index) => ({
      id,
      paymentId: firstPayment.id,
      expectedAmountCentavos: 12500,
      expectedCurrency: "PHP",
      gatewaySessionId: index >= 75 ? null : `cs_page_${stamp}_${index}`,
      lifecycle: index >= 75 ? "PREPARING" : "PAID_EXCEPTION",
      paidAmountCentavos: index >= 75 ? null : 10000,
      paidCurrency: index >= 75 ? null : "PHP",
      paidAt: index >= 75 ? null : pageStamp,
      createdAt: index >= 75
        ? pageStamp : new Date(pageStamp.getTime() - 1000),
      reconciliationReason: index >= 75
        ? "CHECKOUT_OUTCOME_UNCERTAIN" : "AMOUNT_MISMATCH",
      reconciliationStatus: "PENDING",
    })),
  });
  let pageCursor;
  let pageNumber = 0;
  let olderId;
  const seenPageIds = new Set();
  do {
    const page = await request(
      `/doctor/payments/reconciliation${pageCursor ? `?cursor=${pageCursor}` : ""}`,
      { headers: secretaryHeaders },
    );
    pageNumber += 1;
    assert.ok(page.exceptions.length <= 25);
    for (const item of page.exceptions) {
      assert.equal(seenPageIds.has(item.id), false, "Pages must not repeat a checkout.");
      seenPageIds.add(item.id);
      if (pageNumber > 4 && pageIds.slice(0, 75).includes(item.id)) olderId = item.id;
    }
    if (pageNumber === 1) {
      assert.ok(page.nextCursor);
      await assert.rejects(
        request(`/doctor/payments/reconciliation?cursor=${page.nextCursor}`, {
          headers: otherSecretaryHeaders,
        }),
        /400: Checkout exception page cursor is invalid/,
      );
    }
    pageCursor = page.nextCursor;
    assert.ok(pageNumber < 10, "Pagination must reach the end.");
  } while (pageCursor);
  assert.ok(pageNumber >= 5);
  assert.equal(pageIds.every((id) => seenPageIds.has(id)), true);
  assert.equal(pageIds.slice(75).every((id) => seenPageIds.has(id)), true,
    "Null paid times must remain reachable across a page boundary.");
  assert.ok(olderId, "An exception after page four must be reachable.");
  await request(`/doctor/payments/reconciliation/${olderId}/review`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ note: "Older exception checked in external ledger." }),
  });
  assert.equal((await prisma.paymentCheckoutSession.findUniqueOrThrow({
    where: { id: olderId },
  })).reconciliationStatus, "REVIEWED");

  for (const mode of ["webhook", "sync"]) {
    const medicalRequest = await prisma.medicalRequest.create({
      data: {
        patientId, doctorId, isDoctorCreated: true, requestType: "MEDICAL_CERTIFICATE",
        purpose: `Automatic online delivery via ${mode}`, deliveryMethod: "ONLINE", status: "READY_FOR_RELEASE",
        documentFileName: `medical-copy-${mode}.pdf`, documentMimeType: "application/pdf",
        documentStoragePath: `local:fixtures/medical-copy-${stamp}-${mode}.pdf`, documentUploadedAt: new Date(),
        paymentRecord: { create: {
          subtotal: 75, totalDiscount: 0, amountDue: 75, amountPaid: 0,
          method: "CASH", status: "UNPAID", isPosted: true, recordedById: secretaryUserId,
          lineItems: { create: { label: "Medical certificate", amount: 75, sortOrder: 0 } },
        } },
      },
      include: { paymentRecord: true },
    });
    medicalRequestIds.push(medicalRequest.id);
    const medicalPaymentId = medicalRequest.paymentRecord.id;
    paymentIds.push(medicalPaymentId);
    await request(`/doctor/payments/${medicalPaymentId}/qr`, { method: "POST", headers: secretaryHeaders });
    const pending = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: medicalPaymentId } });
    const intent = paymentIntents.get(pending.paymongoPaymentIntentId);
    const paidPayment = {
      id: `pay_medical_${stamp}_${mode}`, type: "payment",
      attributes: {
        amount: 7500, currency: "PHP", paid_at: Math.floor(Date.now() / 1000),
        payment_intent_id: intent.id, source: { type: "qrph" }, status: "paid",
      },
    };
    intent.attributes.status = "succeeded";
    intent.attributes.payments = [paidPayment];
    const event = { data: {
      id: `evt_medical_${stamp}_${mode}`, type: "event",
      attributes: { type: "payment.paid", data: paidPayment },
    } };
    if (mode === "webhook") await sendPayMongoWebhook(event);
    else await request(`/doctor/payments/${medicalPaymentId}/qr`, { headers: secretaryHeaders });
    const released = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: medicalRequest.id } });
    assert.equal(released.status, "RELEASED", `${mode} must automatically send a prepared paid copy.`);
    assert.equal(released.completedById, null);
    assert.ok(released.releasedAt);
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: medicalPaymentId } })).status, "VERIFIED");
    if (mode === "webhook") await sendPayMongoWebhook(event);
    else await request(`/doctor/payments/${medicalPaymentId}/qr`, { headers: secretaryHeaders });
    const notices = await prisma.notification.findMany({ where: { medicalRequestId: medicalRequest.id } });
    assert.equal(notices.filter(notice => notice.userId === secretaryUserId && notice.deduplicationKey ===
      `staff:payment-verified:${medicalPaymentId}:${secretaryUserId}`).length, 1);
    assert.equal(notices.filter(notice => notice.userId === patientUserId && notice.title !== "Online payment verified").length, 1);
    assert.equal(await prisma.auditTrail.count({ where: {
      entityId: medicalRequest.id, action: "MEDICAL_REQUEST_FULFILLED",
    } }), 1);
  }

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

  if (patientId) {
    await prisma.archive.deleteMany({
      where: { entityType: "PATIENT", entityId: patientId },
    });
  }

  if (appointmentIds.length > 0) {
    await prisma.appointment.deleteMany({
      where: { id: { in: appointmentIds } },
    });
  }
  if (medicalRequestIds.length > 0) {
    await prisma.auditTrail.deleteMany({ where: { entityId: { in: medicalRequestIds } } });
    await prisma.medicalRequest.deleteMany({ where: { id: { in: medicalRequestIds } } });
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

import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import sharp from "sharp";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { recordPaymentSchema } from "../../src/common/validators/operationsSchemas.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { createPatientMedicalRequest, listPatientMedicalRequests, listDoctorMedicalRequests, getPatientMedicalRequestDocument,
  reconcilePaidMedicalRequests, cancelPatientMedicalRequest, reviewSecretaryMedicalRequest, fulfillSecretaryMedicalRequest, saveDoctorMedicalRequestDocument, listMedicalRequestPriceRules } from "../../src/services/medicalRequestService.js";
import { createMedicalCertificateFromRequest, finishMedicalCertificate, verifyMedicalCertificate } from "../../src/services/medicalCertificateService.js";
import { renderVisitProofPdf } from "../../src/services/visitProofService.js";
import { recordSecretaryMedicalRequestPayment } from "../../src/services/staffOperationsService.js";
import { deleteMedicalRequestDocument, medicalRequestDocumentDirectory } from "../../src/services/documentStorageService.js";
import { listPatientPayments } from "../../src/services/paymentService.js";

assert.equal(env.NODE_ENV, "test");
const dbUrl = new URL(env.DATABASE_URL);
assert.equal(dbUrl.hostname, "localhost");
assert.match(dbUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(env.STORAGE_DRIVER, "local");
const today = getBusinessDateText();
let checks = 0;
let contactSequence = 100;
const check = async (name, test) => { await test(); checks++; console.log(`PASS ${name}`); };

async function account(code, name, assignedDoctorId) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = { firstName: "Fixture", lastName: name, contactNumber: `09123456${contactSequence++}` };
  return prisma.user.create({ data: { email: `${randomUUID()}@eopd.test`, roleId: role.id,
    firebaseUid: `supabase:${randomUUID()}`, termsAcceptedAt: new Date(), termsVersion: "test",
    ...(code === "DOCTOR" ? { doctor: { create: { ...profile, licenseNumber: randomUUID(), specialization: "Internal Medicine" } } }
      : code === "DOCTOR_SECRETARY" ? { doctorSecretary: { create: { ...profile, assignedDoctorId, employeeNumber: randomUUID() } } }
        : { patient: { create: { ...profile, addressLine: "Fictional clinic address", dateOfBirth: new Date("1990-01-01") } } }),
  }, include: { doctor: true, patient: true } });
}

try {
  await ensureSystemRoles();
  const doctor = await account("DOCTOR", "Doctor");
  const foreignDoctor = await account("DOCTOR", "Foreign");
  const secretary = await account("DOCTOR_SECRETARY", "Secretary", doctor.doctor.id);
  const foreignSecretary = await account("DOCTOR_SECRETARY", "ForeignSecretary", foreignDoctor.doctor.id);
  const patient = await account("PATIENT", "Patient");
  const other = await account("PATIENT", "Other");
  const visit = await prisma.appointment.create({ data: { doctorId: doctor.doctor.id, patientId: patient.patient.id,
    appointmentDate: new Date(`${today}T00:00:00Z`), startTime: "08:00", endTime: "08:30", bookedById: patient.id, bookingPath: "APPOINTMENT", source: "ONLINE", status: "COMPLETED", completedAt: new Date() } });
  const rate = await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "REQUEST_MEDICAL_CERTIFICATE", category: "MEDICAL_REQUEST", name: "Medical certificate", amount: 200, createdById: secretary.id, updatedById: secretary.id } });
  const input = (extra = {}) => ({ appointmentId: visit.id, priceRuleId: rate.id, requestType: "MEDICAL_CERTIFICATE", certificateKind: "DOCTOR_CERTIFICATE", purpose: "Fictional school requirement", quotedAmount: 200, submissionKey: randomUUID(), ...extra });
  const proofInput = input({ certificateKind: "PROOF_OF_VISIT", priceRuleId: undefined });
  await check("unconfigured proof pricing blocks creation instead of assuming a fee", async () => {
    await assert.rejects(createPatientMedicalRequest(patient.id, proofInput), /active price/);
  });
  const proofRate = await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "REQUEST_PROOF_OF_VISIT", category: "MEDICAL_REQUEST", name: "Proof of visit", amount: 75, createdById: secretary.id, updatedById: secretary.id } });
  await check("missing doctor signature disables proof availability and blocks creating a payable bill", async () => {
    const before = await prisma.paymentRecord.count();
    const prices = await listMedicalRequestPriceRules(patient.id, visit.id);
    const proofPrice = prices.find(price => price.certificateKind === "PROOF_OF_VISIT");
    assert.equal(proofPrice.available, false); assert.match(proofPrice.availabilityReason, /save a signature/);
    await assert.rejects(createPatientMedicalRequest(patient.id, input({ priceRuleId: proofRate.id, certificateKind: "PROOF_OF_VISIT", quotedAmount: 75 })), /save a signature/);
    assert.equal(await prisma.paymentRecord.count(), before);
  });
  await check("server rejects a stale quote and mismatched certificate rate", async () => {
    await assert.rejects(createPatientMedicalRequest(patient.id, input({ quotedAmount: 199 })), /fee changed/);
    await assert.rejects(createPatientMedicalRequest(patient.id, input({ certificateKind: "PROOF_OF_VISIT" })), /rate is not available/);
  });
  const payload = input();
  const [requested, retry] = await Promise.all([createPatientMedicalRequest(patient.id, payload), createPatientMedicalRequest(patient.id, payload)]);
  await check("concurrent retries create one request and one immediately posted bill", async () => {
    assert.equal(requested.id, retry.id); assert.equal(requested.payment.isPosted, true); assert.equal(requested.payment.status, "UNPAID");
    assert.equal(await prisma.paymentRecord.count({ where: { medicalRequestId: requested.id } }), 1);
    const retryWithUpdatedDisplayPrice = await createPatientMedicalRequest(patient.id, { ...payload, quotedAmount: 250 });
    assert.equal(retryWithUpdatedDisplayPrice.id, requested.id); assert.equal(retryWithUpdatedDisplayPrice.payment.amountDue, 200);
    await assert.rejects(createPatientMedicalRequest(other.id, payload), /submission changed/);
    await assert.rejects(createPatientMedicalRequest(patient.id, { ...payload, purpose: "A different purpose" }), /submission changed/);
  });
  await check("unpaid requests are payable but cannot enter doctor preparation or be downloaded", async () => {
    assert.equal((await listPatientPayments(patient.id)).some(p => p.id === requested.payment.id), true);
    assert.equal((await listDoctorMedicalRequests(doctor.id)).requests.some(r => r.id === requested.id), false);
    await assert.rejects(createMedicalCertificateFromRequest(doctor.id, requested.id), /Payment.*verified/);
    await assert.rejects(getPatientMedicalRequestDocument(patient.id, requested.id), /not available/);
  });
  await check("a direct upload cannot bypass the server payment gate and its temporary file is removed", async () => {
    await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
    const filePath = path.join(medicalRequestDocumentDirectory, `${randomUUID()}.pdf`);
    await fs.writeFile(filePath, "%PDF-1.4\nfixture");
    await assert.rejects(saveDoctorMedicalRequestDocument(doctor.id, requested.id, { path: filePath, originalname: "fixture.pdf", mimetype: "application/pdf", size: 16 }), /Payment.*verified/);
    await assert.rejects(fs.access(filePath));
  });
  const pay = async (request, selectedRate = rate) => recordSecretaryMedicalRequestPayment(secretary.id, request.id, recordPaymentSchema.parse({
    servicePriceRuleId: selectedRate.id, subtotal: Number(selectedRate.amount), totalDiscount: 0, amountPaid: Number(selectedRate.amount), method: "CASH", paymentProvider: "", externalReference: "",
  }));
  await pay(requested);
  await check("only the request's verified bill unlocks its doctor worklist and editor", async () => {
    assert.equal((await listDoctorMedicalRequests(doctor.id)).requests.some(r => r.id === requested.id), true);
    await assert.rejects(cancelPatientMedicalRequest(patient.id, requested.id), /cannot be cancelled/);
    await assert.rejects(createMedicalCertificateFromRequest(foreignDoctor.id, requested.id), /not found/);
  });
  const signature = await sharp({ create: { width: 120, height: 40, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.8 } } }).png().toBuffer();
  await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: { dataUrl: `data:image/png;base64,${signature.toString("base64")}`, mimeType: "image/png", width: 120, height: 40 } } });
  const editor = await createMedicalCertificateFromRequest(doctor.id, requested.id);
  await finishMedicalCertificate(doctor.id, editor.certificateId, { revision: 0, confirmed: true, draft: { template: "PATIENT_SCOPE_V1", statement: "Fictional test findings.", recommendations: "Fictional test advice.", issueDate: today, validUntil: "" } });
  await check("paid doctor certificates still sign, release, and download through existing flows", async () => {
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: requested.id } })).status, "RELEASED");
    assert.equal((await getPatientMedicalRequestDocument(patient.id, requested.id)).body.subarray(0, 4).toString(), "%PDF");
  });
  const proof = await createPatientMedicalRequest(patient.id, input({ priceRuleId: proofRate.id, certificateKind: "PROOF_OF_VISIT", quotedAmount: 75 }));
  await check("a missing license also blocks new proof requests before payment", async () => {
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { licenseNumber: "" } });
    try {
      await assert.rejects(createPatientMedicalRequest(patient.id, input({ priceRuleId: proofRate.id, certificateKind: "PROOF_OF_VISIT", quotedAmount: 75 })), /license number/);
    } finally { await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { licenseNumber: doctor.doctor.licenseNumber } }); }
  });
  await check("unpaid proof is not generated, cannot enter the doctor editor, and protects ownership", async () => {
    await reconcilePaidMedicalRequests();
    assert.equal(await prisma.medicalCertificateVersion.count({ where: { requestId: proof.id } }), 0);
    await assert.rejects(createMedicalCertificateFromRequest(doctor.id, proof.id), /automatically/);
    await assert.rejects(getPatientMedicalRequestDocument(other.id, requested.id), /not available/);
  });
  await pay(proof, proofRate);
  await check("signature removal after payment preserves settlement until the signature is restored", async () => {
    const savedDoctor = await prisma.doctor.findUniqueOrThrow({ where: { id: doctor.doctor.id } });
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: null } });
    try {
      await reconcilePaidMedicalRequests();
      const pending = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: proof.id }, include: { paymentRecord: true } });
      assert.equal(pending.status, "PENDING"); assert.equal(pending.paymentRecord.status, "VERIFIED");
      assert.equal(await prisma.medicalCertificateVersion.count({ where: { requestId: proof.id } }), 0);
    } finally { await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: savedDoctor.certificateSignature } }); }
  });
  await check("a proof generation failure preserves settled payment and remains retryable", async () => {
    const originalTransaction = prisma.$transaction;
    prisma.$transaction = function (operation, options) {
      return originalTransaction.call(prisma, transaction => operation(new Proxy(transaction, {
        get(target, property) {
          if (property !== "medicalCertificateVersion") return Reflect.get(target, property);
          return new Proxy(target.medicalCertificateVersion, { get(model, method) {
            if (method === "create") return async () => { throw new Error("Simulated proof storage-record failure"); };
            return Reflect.get(model, method);
          } });
        },
      })), options);
    };
    try { await listPatientMedicalRequests(patient.id); }
    finally { prisma.$transaction = originalTransaction; }
    const pending = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: proof.id }, include: { paymentRecord: true } });
    assert.equal(pending.status, "PENDING"); assert.equal(pending.paymentRecord.status, "VERIFIED");
    assert.equal(await prisma.medicalCertificateVersion.count({ where: { requestId: proof.id } }), 0);
  });
  await Promise.all([listPatientMedicalRequests(patient.id), reconcilePaidMedicalRequests()]);
  await check("paid proof generates and releases exactly once across competing retries", async () => {
    await reconcilePaidMedicalRequests();
    const versions = await prisma.medicalCertificateVersion.findMany({ where: { requestId: proof.id } });
    assert.equal(versions.length, 1); assert.equal(versions[0].isSystemGenerated, true); assert.equal(versions[0].generatedByDoctorId, null);
    assert.equal(versions[0].snapshot.patientName, "Fixture Patient");
    assert.equal(versions[0].snapshot.signatureImage.dataUrl, `data:image/png;base64,${signature.toString("base64")}`);
    assert.equal(versions[0].snapshot.signedAutomatically, true);
    assert.equal(versions[0].snapshot.licenseNumber, doctor.doctor.licenseNumber);
    assert.equal((await getPatientMedicalRequestDocument(patient.id, proof.id)).body.subarray(0, 4).toString(), "%PDF");
    assert.equal(await prisma.auditTrail.count({ where: { entityId: proof.id, action: "MEDICAL_REQUEST_FULFILLED" } }), 1);
  });
  await check("public proof verification identifies the hospital without revealing patient details", async () => {
    const token = randomBytes(32).toString("base64url"); const crypto = await import("node:crypto");
    const version = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { requestId: proof.id } });
    await prisma.medicalCertificateVersion.update({ where: { id: version.id }, data: { verificationTokenHash: crypto.createHash("sha256").update(token).digest("hex") } });
    const verified = await verifyMedicalCertificate(token);
    assert.equal(verified.documentType, "Proof of visit"); assert.match(verified.issuer, /Hospital/); assert.equal(verified.patientName, undefined);
    assert.equal(verified.signedAutomatically, true); assert.equal(verified.licenseNumber, doctor.doctor.licenseNumber);
    assert.equal(verified.signatureImage, undefined);
  });
  await check("editing the doctor's saved signature never rewrites a previously issued proof", async () => {
    const before = (await getPatientMedicalRequestDocument(patient.id, proof.id)).body;
    const savedDoctor = await prisma.doctor.findUniqueOrThrow({ where: { id: doctor.doctor.id } });
    const replacement = await sharp({ create: { width: 120, height: 40, channels: 4, background: { r: 50, g: 60, b: 70, alpha: 0.8 } } }).png().toBuffer();
    await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: { ...savedDoctor.certificateSignature, dataUrl: `data:image/png;base64,${replacement.toString("base64")}` }, certificateSignatureRevision: { increment: 1 } } });
    try {
      await reconcilePaidMedicalRequests();
      assert.deepEqual((await getPatientMedicalRequestDocument(patient.id, proof.id)).body, before);
      const issued = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { requestId: proof.id } });
      assert.equal(issued.snapshot.signatureImage.dataUrl, savedDoctor.certificateSignature.dataUrl);
      assert.equal(issued.snapshot.signatureImage.revision, savedDoctor.certificateSignatureRevision);
    } finally { await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { certificateSignature: savedDoctor.certificateSignature } }); }
  });
  const pickup = await createPatientMedicalRequest(patient.id, input({ priceRuleId: proofRate.id, certificateKind: "PROOF_OF_VISIT", quotedAmount: 75, deliveryMethod: "HOSPITAL_PICKUP" }));
  await pay(pickup, proofRate); await reconcilePaidMedicalRequests();
  await check("pickup requires physical handover and preserves secretary scoping", async () => {
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: pickup.id } })).status, "READY_FOR_RELEASE");
    await assert.rejects(fulfillSecretaryMedicalRequest(foreignSecretary.id, pickup.id, { action: "COMPLETE_PICKUP" }), /not found/);
    await assert.rejects(getPatientMedicalRequestDocument(patient.id, pickup.id), /not available/);
    const completed = await fulfillSecretaryMedicalRequest(secretary.id, pickup.id, { action: "COMPLETE_PICKUP" });
    assert.equal(completed.status, "RELEASED");
  });
  const declined = await createPatientMedicalRequest(patient.id, input()); await pay(declined);
  await reviewSecretaryMedicalRequest(doctor.id, declined.id, { status: "REJECTED", rejectionReason: "Fictional assessment cannot be certified." }, "DOCTOR");
  await check("doctor refusal retains payment evidence until the secretary records the full refund", async () => {
    const current = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: declined.id }, include: { paymentRecord: true } });
    assert.ok(current.refundRequestedAt); assert.equal(current.paymentRecord.status, "VERIFIED");
    await assert.rejects(createMedicalCertificateFromRequest(doctor.id, declined.id), /closed/);
    await assert.rejects(fulfillSecretaryMedicalRequest(secretary.id, declined.id, { action: "RECORD_REFUND", reference: "REF-TEST", confirmed: false }));
    const action = { action: "RECORD_REFUND", reference: "REF-TEST", confirmed: true };
    const refund = await fulfillSecretaryMedicalRequest(secretary.id, declined.id, action);
    assert.equal(refund.payment.status, "REFUNDED"); assert.ok(refund.refundCompletedAt);
    await fulfillSecretaryMedicalRequest(secretary.id, declined.id, action);
    assert.equal(await prisma.auditTrail.count({ where: { entityId: declined.id, action: "MEDICAL_REQUEST_REFUND_RECORDED" } }), 1);
    const history = await listPatientPayments(patient.id, { page: 1, view: "HISTORY" });
    assert.equal(history.payments.some(payment => payment.id === declined.payment.id && payment.status === "REFUNDED"), true);
    const currentBills = await listPatientPayments(patient.id, { page: 1, view: "CURRENT" });
    assert.equal(currentBills.payments.some(payment => payment.id === declined.payment.id), false);
  });
  await check("authorized zero-fee proof settles without fabricating received money", async () => {
    await prisma.doctorServicePriceRule.update({ where: { id: proofRate.id }, data: { amount: 0 } });
    const zero = await createPatientMedicalRequest(patient.id, input({ priceRuleId: proofRate.id, certificateKind: "PROOF_OF_VISIT", quotedAmount: 0 }));
    assert.equal(zero.payment.status, "VERIFIED"); assert.equal(zero.payment.amountPaid, 0);
    await reconcilePaidMedicalRequests();
    assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: zero.id } })).status, "RELEASED");
  });
  await check("proof rendering requires the saved doctor signature and retains the reference stationery", async () => {
    const snapshot = { patientName: "Fictional Person", consultationDate: today, doctorName: "Fictional Doctor, MD", issueDate: today,
      licenseNumber: "SAMPLE-ONLY", signatureImage: { dataUrl: `data:image/png;base64,${signature.toString("base64")}` } };
    await assert.rejects(renderVisitProofPdf({ ...snapshot, signatureImage: null }, "PV-TEST", "https://example.test/verify"), /saved signature/);
    const pdf = await renderVisitProofPdf(snapshot, "PV-TEST", "https://example.test/verify");
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF"); assert.ok(pdf.length > 5000);
  });
  console.log(`Payment-first certificates: ${checks} checks passed.`);
} finally {
  const files = await prisma.medicalRequest.findMany({ where: { documentStoragePath: { not: null } }, select: { documentStoragePath: true } });
  for (const file of files) await deleteMedicalRequestDocument(file.documentStoragePath);
  await prisma.$disconnect();
}

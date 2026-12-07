import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { backfillMissingDoctorPrices, copySharedPricesToDoctor, createDoctorPriceRule, updateDoctorPriceRule } from "../../src/services/doctorPriceRuleService.js";
import { ensureConsultationCharge } from "../../src/services/consultationBillingService.js";
import { createPatientMedicalRequest } from "../../src/services/medicalRequestService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-7);
const password = "DoctorPrices123!";
const emails = ["patient", "admin", "doctor-a", "doctor-b", "secretary-a", "secretary-b"]
  .map((label) => `doctor-prices-${label}-${stamp}@eopd.test`);
const users = [];
const rules = [];
let fallbackCertificateAmount;
let server;
let baseUrl;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  return { status: response.status, body: await response.json() };
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const passwordHash = await hash(password, 4);
  const common = (email, roleCode) => ({
    email, passwordHash, roleId: roles[roleCode],
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  });
  const patient = await prisma.user.create({
    data: {
      ...common(emails[0], "PATIENT"),
      patient: { create: {
        firstName: "Price", lastName: "Patient", contactNumber: `0911${stamp}`,
        addressLine: "Local test", dateOfBirth: new Date("1990-01-01"),
      } },
    }, include: { patient: true },
  });
  users.push(patient.id);
  const admin = await prisma.user.create({
    data: {
      ...common(emails[1], "ADMIN"),
      administrator: { create: {
        firstName: "Price", lastName: "Admin", employeeNumber: `PRICE-ADMIN-${stamp}`,
        contactNumber: `0912${stamp}`, position: "Administrator",
      } },
    },
  });
  users.push(admin.id);
  const doctors = [];
  for (const [index, email] of emails.slice(2, 4).entries()) {
    const doctor = await prisma.user.create({
      data: {
        ...common(email, "DOCTOR"),
        doctor: { create: {
          firstName: "Price", lastName: `Doctor ${["Alpha", "Beta"][index]}`,
          contactNumber: `0913${index}${stamp.slice(0, 6)}`,
          licenseNumber: `PRICE-DOC-${index}-${stamp}`, specialization: "PEDIATRICIAN",
        } },
      }, include: { doctor: true },
    });
    users.push(doctor.id);
    doctors.push(doctor.doctor);
  }
  const secretaries = [];
  for (const [index, email] of emails.slice(4).entries()) {
    const secretary = await prisma.user.create({
      data: {
        ...common(email, "DOCTOR_SECRETARY"),
        doctorSecretary: { create: {
          assignedDoctorId: doctors[index].id,
          firstName: "Price", lastName: `Secretary ${["Alpha", "Beta"][index]}`,
          employeeNumber: `PRICE-SEC-${index}-${stamp}`,
          contactNumber: `0914${index}${stamp.slice(0, 6)}`,
        } },
      },
    });
    users.push(secretary.id);
    secretaries.push(secretary);
  }

  for (const [code, amount] of [["OPD_CONSULTATION", 500], ["REQUEST_MEDICAL_CERTIFICATE", 125]]) {
    const shared = await prisma.servicePriceRule.upsert({
      where: { code }, update: {},
      create: { code, name: code === "OPD_CONSULTATION" ? "OPD consultation" : "Medical certificate", amount, createdById: admin.id, updatedById: admin.id },
    });
    if (shared.createdById === admin.id) rules.push(shared.id);
    if (code === "REQUEST_MEDICAL_CERTIFICATE") fallbackCertificateAmount = Number(shared.amount);
  }
  const rollBackCatchUp = new Error("Roll back startup backfill test");
  await assert.rejects(prisma.$transaction(async (transaction) => {
    await backfillMissingDoctorPrices(transaction);
    await backfillMissingDoctorPrices(transaction);
    for (const doctor of doctors) {
      assert.equal(await transaction.doctorServicePriceRule.count({
        where: { doctorId: doctor.id, code: "OPD_CONSULTATION" },
      }), 1);
    }
    throw rollBackCatchUp;
  }), (error) => error === rollBackCatchUp);
  for (const doctor of doctors) {
    await prisma.$transaction((transaction) => copySharedPricesToDoctor(transaction, doctor.id));
    await prisma.$transaction((transaction) => copySharedPricesToDoctor(transaction, doctor.id));
    assert.equal(await prisma.doctorServicePriceRule.count({ where: { doctorId: doctor.id, code: "OPD_CONSULTATION" } }), 1);
  }

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (email) => {
    const response = await request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200);
    return { Authorization: `Bearer ${response.body.accessToken}` };
  };
  const adminHeaders = await login(emails[1]);
  const patientHeaders = await login(emails[0]);
  const doctorAHeaders = await login(emails[2]);
  const secretaryAHeaders = await login(emails[4]);
  const secretaryBHeaders = await login(emails[5]);

  const newDoctor = await request("/admin/users", {
    method: "POST", headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR", email: `doctor-prices-new-${stamp}@eopd.test`, password,
      firstName: "New", lastName: "Doctor", contactNumber: `0915${stamp}`,
      licenseNumber: `PRICE-NEW-${stamp}`, specialization: "PEDIATRICIAN",
    }),
  });
  assert.equal(newDoctor.status, 201, JSON.stringify(newDoctor.body));
  users.push(newDoctor.body.user.id);
  assert.equal(await prisma.doctorServicePriceRule.count({
    where: { doctorId: newDoctor.body.user.doctorProfileId, code: "OPD_CONSULTATION" },
  }), 1);
  const promoted = await prisma.user.create({
    data: {
      ...common(`doctor-prices-promote-${stamp}@eopd.test`, "PATIENT"),
      patient: { create: {
        firstName: "Promote", lastName: "Patient", contactNumber: `0916${stamp}`,
        addressLine: "Local test", dateOfBirth: new Date("1991-01-01"),
      } },
    },
  });
  users.push(promoted.id);
  const assigned = await request(`/admin/users/${promoted.id}/role`, {
    method: "PATCH", headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR", firstName: "Promoted", lastName: "Doctor",
      contactNumber: `0917${stamp}`, licenseNumber: `PRICE-PROMOTE-${stamp}`,
      specialization: "PEDIATRICIAN",
    }),
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(await prisma.doctorServicePriceRule.count({
    where: { doctorId: assigned.body.user.doctorProfileId, code: "OPD_CONSULTATION" },
  }), 1);

  assert.equal((await request("/admin/price-rules", { headers: adminHeaders })).status, 404);
  assert.equal((await request("/doctor/managed-price-rules", { headers: adminHeaders })).status, 403);
  const managedA = await request("/doctor/managed-price-rules", { headers: secretaryAHeaders });
  assert.equal(managedA.status, 200);
  assert.equal(managedA.body.doctorId, doctors[0].id);
  const managedB = await request("/doctor/managed-price-rules", { headers: secretaryBHeaders });
  assert.equal(managedB.status, 200);
  for (const headers of [patientHeaders, doctorAHeaders]) {
    assert.equal((await request("/doctor/managed-price-rules", { headers })).status, 403);
  }
  const consultationA = managedA.body.priceRules.find(rule => rule.code === "OPD_CONSULTATION");
  const consultationB = managedB.body.priceRules.find(rule => rule.code === "OPD_CONSULTATION");
  const certificateA = managedA.body.priceRules.find(rule => rule.code === "REQUEST_MEDICAL_CERTIFICATE");
  assert.notEqual(consultationA.id, consultationB.id);
  const actor = { actorUserId: secretaries[0].id };
  const put = (id, body, headers = secretaryAHeaders) => request(`/doctor/managed-price-rules/${id}`, {
    method: "PUT", headers, body: JSON.stringify(body),
  });
  const post = body => request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders, body: JSON.stringify(body),
  });
  for (const body of [
    { code: `REQUEST_INVENTED_${stamp}`, amount: 90 },
    { code: `OPD_INVENTED_${stamp}`, amount: 90 },
  ]) assert.equal((await post(body)).status, 403);
  for (const metadata of [
    { name: "Changed service" }, { code: "REQUEST_OTHER" },
    { category: "MEDICAL_REQUEST" }, { description: "Changed description" },
    { doctorId: doctors[1].id },
  ]) assert.equal((await put(consultationA.id, { amount: 999, ...metadata })).status, 400);
  assert.equal(Number((await prisma.doctorServicePriceRule.findUniqueOrThrow({where:{id:consultationA.id}})).amount), consultationA.amount);
  assert.equal((await post({ code: "REQUEST_PROOF_OF_VISIT", name: "Invented proof", amount: 75 })).status, 400);
  await assert.rejects(createDoctorPriceRule(actor, { code: `REQUEST_DIRECT_${stamp}`, amount: 100 }), /existing services/);
  await assert.rejects(updateDoctorPriceRule(actor, consultationA.id, { name: "Bypass", amount: 999 }), error => error.name === "ZodError");
  for (const amount of [0, -1, 1_000_001, "invalid"]) assert.equal((await put(consultationA.id, { amount })).status, 400);
  assert.equal((await put(consultationA.id, {})).status, 400);
  assert.equal((await put(consultationB.id, { amount: 999 })).status, 404);

  const proof = await post({ code: "REQUEST_PROOF_OF_VISIT", amount: 75 });
  assert.equal(proof.status, 201, JSON.stringify(proof.body));
  assert.equal(proof.body.priceRule.name, "Proof of visit");
  assert.equal(proof.body.priceRule.category, "MEDICAL_REQUEST");
  assert.equal(proof.body.priceRule.isActive, true);
  assert.equal((await post({ code: "REQUEST_PROOF_OF_VISIT", amount: 80 })).status, 409);
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryBHeaders }))
    .body.priceRules.some(rule => rule.id === proof.body.priceRule.id), false);
  assert.equal((await request(`/doctor/managed-price-rules/${proof.body.priceRule.id}`, {method:"DELETE",headers:secretaryAHeaders})).status, 403);
  assert.equal((await request(`/doctor/managed-price-rules/${proof.body.priceRule.id}`, {method:"DELETE",headers:secretaryBHeaders})).status, 404);
  const beforeTemplateRemoval = await prisma.doctorServicePriceRule.count({where:{doctorId:doctors[0].id}});
  assert.equal((await request("/doctor/managed-price-rules/templates/REQUEST_LABORATORY_REQUEST", {method:"DELETE",headers:secretaryAHeaders})).status, 403);
  assert.equal(await prisma.doctorServicePriceRule.count({where:{doctorId:doctors[0].id}}), beforeTemplateRemoval);

  // Historical service definitions can still have their prices managed without being renamed.
  const historical = await prisma.doctorServicePriceRule.create({data:{
    doctorId:doctors[0].id, code:`REQUEST_HISTORICAL_${stamp}`, category:"MEDICAL_REQUEST",
    name:"Existing referral letter", description:"Retained definition", amount:90,
    createdById:admin.id, updatedById:admin.id,
  }});
  const changedHistorical = await put(historical.id, {amount:95.50,isActive:false});
  assert.equal(changedHistorical.status, 200);
  assert.equal(changedHistorical.body.priceRule.name, historical.name);
  assert.equal(changedHistorical.body.priceRule.description, historical.description);
  assert.equal(changedHistorical.body.priceRule.amount, 95.5);
  assert.equal((await request("/doctor/price-rules",{headers:secretaryAHeaders})).body.priceRules.some(rule=>rule.id===historical.id),false);

  const placeholder = await prisma.doctorServicePriceRule.create({data:{
    doctorId:doctors[0].id, code:"OPD_SCHEDULE_CONSULTATION", category:"APPOINTMENT",
    name:"By schedule consultation", description:"Retained description", amount:0, isActive:false, removedAt:new Date(),
    createdById:admin.id, updatedById:admin.id,
  }});
  const restored = await post({code:"OPD_SCHEDULE_CONSULTATION",amount:450,isActive:true});
  assert.equal(restored.status,201);
  assert.equal(restored.body.priceRule.id,placeholder.id);
  assert.equal(restored.body.priceRule.description,placeholder.description);
  assert.equal(restored.body.priceRule.name,placeholder.name);

  assert.equal((await put(consultationA.id,{amount:650})).status,200);
  assert.equal((await put(consultationB.id,{amount:750},secretaryBHeaders)).status,200);
  assert.equal((await put(certificateA.id,{amount:180})).status,200);
  const doctorList = await request("/doctors", {headers:patientHeaders});
  assert.equal(doctorList.body.doctors.find(doctor=>doctor.id===doctors[0].id).consultationPriceRule.amount,650);
  assert.equal(doctorList.body.doctors.find(doctor=>doctor.id===doctors[1].id).consultationPriceRule.amount,750);
  const appointment = await prisma.appointment.create({data:{
    patientId:patient.patient.id, doctorId:doctors[0].id, appointmentDate:new Date("2026-10-19T00:00:00.000Z"),
    startTime:"09:00",endTime:"09:30",bookingPath:"APPOINTMENT",source:"ONLINE",status:"COMPLETED",bookedById:patient.id,completedAt:new Date(),
  }});
  assert.equal((await request(`/doctor/appointments/${appointment.id}/payment`, {
    method:"POST",headers:secretaryAHeaders,body:JSON.stringify({servicePriceRuleId:consultationB.id,subtotal:750,totalDiscount:0,amountPaid:0,method:"CASH",lineItems:[]}),
  })).status,400);
  await prisma.$transaction(transaction=>ensureConsultationCharge(transaction,patient.id,appointment.id));
  const billed = await prisma.paymentRecord.findUniqueOrThrow({where:{appointmentId:appointment.id},include:{lineItems:true}});
  assert.equal(Number(billed.amountDue),650);
  assert.equal(billed.doctorServicePriceRuleId,consultationA.id);
  assert.equal((await put(consultationA.id,{amount:700})).status,200);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({where:{id:billed.id}})).amountDue),650);
  assert.equal((await prisma.paymentLineItem.findFirstOrThrow({where:{paymentId:billed.id,sortOrder:0}})).label,billed.lineItems[0].label);

  const linkedRequest = await createPatientMedicalRequest(patient.id, {
    appointmentId:appointment.id,priceRuleId:certificateA.id,requestType:"MEDICAL_CERTIFICATE",
    certificateKind:"DOCTOR_CERTIFICATE",purpose:"Local test",deliveryMethod:"ONLINE",quotedAmount:180,
  });
  const linkedBill = await prisma.paymentRecord.findUniqueOrThrow({where:{medicalRequestId:linkedRequest.id}});
  assert.equal(Number(linkedBill.amountDue),180);
  assert.equal(linkedBill.isPosted,true);
  assert.equal((await put(certificateA.id,{amount:220,isActive:false})).status,200);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({where:{id:linkedBill.id}})).amountDue),180);
  assert.equal((await request(`/doctor/managed-price-rules/${certificateA.id}`,{method:"DELETE",headers:secretaryAHeaders})).status,403);
  assert.equal((await prisma.doctorServicePriceRule.findUniqueOrThrow({where:{id:certificateA.id}})).removedAt,null);
  await assert.rejects(createPatientMedicalRequest(patient.id, {
    appointmentId:appointment.id,priceRuleId:certificateA.id,requestType:"MEDICAL_CERTIFICATE",purpose:"Unavailable fee",
  }), /price|available|configured|offered/i);
  const fallbackRule = await prisma.servicePriceRule.findUniqueOrThrow({where:{code:"REQUEST_MEDICAL_CERTIFICATE"}});
  assert.equal(Number(fallbackRule.amount),fallbackCertificateAmount,"Doctor-specific edits must preserve the shared fallback.");
  assert.ok(await prisma.auditTrail.count({where:{actorUserId:secretaries[0].id,action:"DOCTOR_PRICE_RULE_UPDATED"}})>=5);
  assert.equal(await prisma.auditTrail.count({where:{actorUserId:secretaries[0].id,action:"DOCTOR_PRICE_RULE_REMOVED"}}),0);
  await prisma.doctorSecretary.update({where:{userId:secretaries[0].id},data:{assignedDoctorId:doctors[1].id}});
  assert.equal((await request("/doctor/managed-price-rules",{headers:secretaryAHeaders})).body.doctorId,doctors[1].id);
  assert.equal((await put(consultationA.id,{amount:800})).status,404);
  console.log("PASS: existing-service prices, first fees, immutable service definitions, blocked catalog edits, doctor scoping, billing snapshots, and price audit records.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: users } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  const documents = await prisma.medicalRequest.findMany({
    where: { patient: { userId: users[0] } }, select: { documentStoragePath: true },
  });
  for (const document of documents) {
    if (document.documentStoragePath) await fs.unlink(document.documentStoragePath).catch(() => {});
  }
  await prisma.paymentRecord.deleteMany({ where: { medicalRequest: { patient: { userId: users[0] } } } });
  await prisma.medicalRequest.deleteMany({ where: { patient: { userId: users[0] } } });
  await prisma.paymentRecord.deleteMany({ where: { appointment: { patient: { userId: users[0] } } } });
  await prisma.appointment.deleteMany({ where: { patient: { userId: users[0] } } });
  await prisma.doctorServicePriceRule.deleteMany({ where: { doctor: { userId: { in: users } } } });
  if (rules.length > 0) await prisma.servicePriceRule.deleteMany({ where: { id: { in: rules } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
}

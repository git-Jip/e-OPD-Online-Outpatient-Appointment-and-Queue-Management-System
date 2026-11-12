import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);

const managedRules = "/doctor/managed-discount-rules";
const availableRules = "/doctor/discount-rules";
const password = "DiscountTest123!";
let server;

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const passwordHash = await hash(password, 4);
  const createUser = (role, email, profile) => prisma.user.create({
    data: { roleId: roles[role], email, passwordHash, termsAcceptedAt: new Date(), termsVersion: "1.0", ...profile },
    include: { doctor: true },
  });
  const doctorA = await createUser("DOCTOR", "discount-doctor-a@eopd.test", { doctor: { create: {
    firstName: "Discount", lastName: "Alpha", contactNumber: "09170000001", licenseNumber: "DISCOUNT-A", specialization: "General Medicine",
  } } });
  const doctorB = await createUser("DOCTOR", "discount-doctor-b@eopd.test", { doctor: { create: {
    firstName: "Discount", lastName: "Beta", contactNumber: "09170000002", licenseNumber: "DISCOUNT-B", specialization: "General Medicine",
  } } });
  const secretaryA = await createUser("DOCTOR_SECRETARY", "discount-secretary-a@eopd.test", { doctorSecretary: { create: {
    firstName: "Discount", lastName: "Alpha", employeeNumber: "DISCOUNT-SEC-A", contactNumber: "09170000003", assignedDoctorId: doctorA.doctor.id,
  } } });
  const secretaryB = await createUser("DOCTOR_SECRETARY", "discount-secretary-b@eopd.test", { doctorSecretary: { create: {
    firstName: "Discount", lastName: "Beta", employeeNumber: "DISCOUNT-SEC-B", contactNumber: "09170000004", assignedDoctorId: doctorB.doctor.id,
  } } });
  const legacyRule = await prisma.discountRule.create({ data: {
    code: "HOSPITAL_DISCOUNT", name: "Hospital discount", valueType: "FIXED_AMOUNT", value: 100, createdById: secretaryA.id,
  } });

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, { method = "GET", token, body } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  async function login(user) {
    const result = await request("/auth/login", { method: "POST", body: { email: user.email, password } });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.accessToken;
  }
  const [tokenA, tokenB, doctorToken] = await Promise.all([login(secretaryA), login(secretaryB), login(doctorA)]);
  assert.equal((await request(managedRules, { token: doctorToken })).status, 403);
  assert.equal((await request(availableRules, { token: doctorToken })).status, 403);
  assert.deepEqual((await request(managedRules, { token: tokenA })).body.discountRules, []);
  assert.equal((await request(`${managedRules}/${legacyRule.id}`, { method: "DELETE", token: tokenA })).status, 404);

  const senior = { name: "Senior Citizen", valueType: "PERCENTAGE", value: 20 };
  const createRule = (token, body) => request(managedRules, { method: "POST", token, body });
  assert.equal((await createRule(tokenA, { ...senior, value: 100.01 })).status, 400);
  assert.equal((await createRule(tokenA, { ...senior, value: 19.999 })).status, 400);
  const duplicateResults = await Promise.all([
    createRule(tokenA, { ...senior, doctorId: doctorB.doctor.id }),
    createRule(tokenA, { ...senior, name: "senior  citizen" }),
  ]);
  assert.deepEqual(duplicateResults.map(({ status }) => status).sort(), [201, 409], JSON.stringify(duplicateResults));
  const { id } = duplicateResults.find(({ status }) => status === 201).body.discountRule;
  assert.deepEqual((await request(availableRules, { token: tokenB })).body.discountRules, []);
  const sameNameDifferentDoctor = await createRule(tokenB, senior);
  assert.equal(sameNameDifferentDoctor.status, 201, JSON.stringify(sameNameDifferentDoctor.body));

  const pwd = { name: "PWD", valueType: "FIXED_AMOUNT", value: 125.5 };
  const edit = (token, body) => request(`${managedRules}/${id}`, { method: "PUT", token, body });
  const remove = (token) => request(`${managedRules}/${id}`, { method: "DELETE", token });
  assert.equal((await edit(tokenB, pwd)).status, 404);
  assert.equal((await remove(tokenB)).status, 404);
  assert.deepEqual((await edit(tokenA, pwd)).body.discountRule, { id, ...pwd, isActive: true });
  assert.deepEqual((await request(availableRules, { token: tokenA })).body.discountRules, [{ id, ...pwd, isActive: true }]);

  const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "MANAGE_PRICE_RULES" } });
  const privilege = { roleId: roles.DOCTOR_SECRETARY, permissionId: permission.id };
  await prisma.rolePermission.delete({ where: { roleId_permissionId: privilege } });
  assert.equal((await request(managedRules, { token: tokenA })).status, 403);
  assert.equal((await remove(tokenA)).status, 403);
  assert.equal((await request(availableRules, { token: tokenA })).status, 200);
  await prisma.rolePermission.create({ data: privilege });

  assert.equal((await remove(tokenA)).status, 200);
  assert.deepEqual((await request(managedRules, { token: tokenA })).body.discountRules, []);
  assert.equal((await prisma.discountRule.findUniqueOrThrow({ where: { id } })).isActive, false);
  const recreated = await createRule(tokenA, pwd);
  assert.equal(recreated.status, 201, JSON.stringify(recreated.body));
  assert.notEqual(recreated.body.discountRule.id, id);
  const audits = await prisma.auditTrail.findMany({ where: { entityId: id, entityType: "DOCTOR_DISCOUNT_RULE" } });
  assert.deepEqual(audits.map(({ action }) => action).sort(), [
    "DOCTOR_DISCOUNT_RULE_CREATED", "DOCTOR_DISCOUNT_RULE_REMOVED", "DOCTOR_DISCOUNT_RULE_UPDATED",
  ]);
  assert.ok(audits.every(({ actorUserId }) => actorUserId === secretaryA.id));
  assert.equal((await prisma.discountRule.findUniqueOrThrow({ where: { id: legacyRule.id } })).doctorId, null);
  console.log("Secretary discount management scope, validation, lifecycle, and audit verified.");
} finally {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await prisma.$disconnect();
}

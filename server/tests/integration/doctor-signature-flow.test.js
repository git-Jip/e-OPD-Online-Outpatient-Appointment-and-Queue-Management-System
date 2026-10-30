import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

// Signature fixtures must never touch a configured clinic or hosted database.
assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/u);
const tag = randomUUID().slice(0, 8);
let server;
let baseUrl;
let checks = 0;

function authorization(user, role) {
  const token = jwt.sign({ role, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET,
    { subject: user.id, expiresIn: "1h" });
  return { Authorization: `Bearer ${token}` };
}

async function createUser(code, label, doctor) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  const profile = code === "DOCTOR"
    ? { doctor: { create: { firstName: "Signature", lastName: label,
      contactNumber: `DOC-${tag}-${label}`, licenseNumber: `PRC-${tag}-${label}`,
      specialization: "Internal Medicine", roomNumber: "101" } } }
    : code === "DOCTOR_SECRETARY"
      ? { doctorSecretary: { create: { firstName: "Signature", lastName: label,
        contactNumber: `SEC-${tag}-${label}`, employeeNumber: `SEC-${tag}-${label}`,
        assignedDoctorId: doctor.doctor.id } } }
      : { patient: { create: { firstName: "Signature", lastName: label,
        contactNumber: `PAT-${tag}-${label}`, dateOfBirth: new Date("1990-01-02T00:00:00Z"),
        addressLine: "Fixture address" } } };
  return prisma.user.create({ data: { email: `signature-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "test", ...profile }, include: { doctor: true } });
}

async function api(headers, { method = "GET", bytes, mime = "image/png", field = "signature" } = {}) {
  let body;
  if (bytes) {
    body = new FormData();
    body.append(field, new Blob([bytes], { type: mime }), mime === "image/jpeg" ? "signature.jpg" : "signature.png");
  }
  const response = await fetch(`${baseUrl}/doctor/profile/signature`, { method, headers, body });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

async function check(name, action) {
  await action(); checks++; console.log(`PASS ${name}`);
}

try {
  await ensureSystemRoles();
  const [doctor, otherDoctor, patient] = await Promise.all([
    createUser("DOCTOR", "Owner"), createUser("DOCTOR", "Other"), createUser("PATIENT", "Patient"),
  ]);
  const secretary = await createUser("DOCTOR_SECRETARY", "Secretary", doctor);
  const doctorHeaders = authorization(doctor, "DOCTOR");
  const otherHeaders = authorization(otherDoctor, "DOCTOR");
  const patientHeaders = authorization(patient, "PATIENT");
  const secretaryHeaders = authorization(secretary, "DOCTOR_SECRETARY");
  const png = await sharp({ create: { width: 180, height: 60, channels: 4,
    background: { r: 28, g: 40, b: 32, alpha: 0.8 } } }).png().toBuffer();
  const jpeg = await sharp(png).flatten({ background: "white" }).jpeg().toBuffer();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  await check("all signature operations require an authenticated doctor", async () => {
    for (const method of ["GET", "PUT", "DELETE"]) {
      const extra = method === "PUT" ? { bytes: png } : {};
      assert.equal((await api(undefined, { method, ...extra })).status, 401);
      assert.equal((await api(patientHeaders, { method, ...extra })).status, 403);
      assert.equal((await api(secretaryHeaders, { method, ...extra })).status, 403);
    }
  });

  await check("a doctor saves and retrieves only their privately normalized signature", async () => {
    assert.deepEqual((await api(doctorHeaders)).body, { signature: null, revision: 0 });
    const saved = await api(doctorHeaders, { method: "PUT", bytes: png });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.revision, 1);
    assert.equal(saved.body.signature.revision, 1);
    assert.equal(saved.body.signature.mimeType, "image/png");
    assert.match(saved.body.signature.dataUrl, /^data:image\/png;base64,/u);
    const decoded = Buffer.from(saved.body.signature.dataUrl.split(",")[1], "base64");
    const metadata = await sharp(decoded).metadata();
    assert.equal(metadata.width, 180);
    assert.equal(metadata.height, 60);
    assert.ok(!metadata.exif);
    assert.match(saved.headers.get("cache-control"), /private.*no-store/u);
    assert.deepEqual((await api(doctorHeaders)).body, saved.body);
    assert.deepEqual((await api(otherHeaders)).body, { signature: null, revision: 0 });
  });

  await check("JPG replaces the signature and increments its independent revision", async () => {
    const replaced = await api(doctorHeaders, { method: "PUT", bytes: jpeg, mime: "image/jpeg" });
    assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
    assert.equal(replaced.body.revision, 2);
    assert.equal(replaced.body.signature.mimeType, "image/png");
    assert.equal((await api(otherHeaders)).body.revision, 0);
  });

  await check("invalid, corrupt, oversized and out-of-bounds images preserve the stored signature", async () => {
    const tooSmall = await sharp({ create: { width: 5, height: 5, channels: 3, background: "black" } }).png().toBuffer();
    const tooWide = await sharp({ create: { width: 4097, height: 10, channels: 3, background: "black" } }).png().toBuffer();
    const attempts = [
      { bytes: Buffer.from("not an image") },
      { bytes: png.subarray(0, Math.floor(png.length / 2)) },
      { bytes: jpeg.subarray(0, Math.floor(jpeg.length / 2)), mime: "image/jpeg" },
      { bytes: tooSmall }, { bytes: tooWide },
      { bytes: Buffer.alloc(2 * 1024 * 1024 + 1) },
      { bytes: png, mime: "image/svg+xml" },
      { bytes: png, field: "document" },
      {},
    ];
    for (const attempt of attempts) {
      const result = await api(doctorHeaders, { method: "PUT", ...attempt });
      assert.equal(result.status, 400, JSON.stringify(result.body));
    }
    assert.equal((await api(doctorHeaders)).body.revision, 2);
  });

  await check("removal increments the revision and audit records never store image data", async () => {
    const removed = await api(doctorHeaders, { method: "DELETE" });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.deepEqual(removed.body, { signature: null, revision: 3 });
    assert.deepEqual((await api(doctorHeaders)).body, removed.body);
    const audits = await prisma.auditTrail.findMany({ where: {
      actorUserId: doctor.id, action: { in: ["DOCTOR_SIGNATURE_SAVED", "DOCTOR_SIGNATURE_REMOVED"] },
    } });
    assert.equal(audits.length, 3);
    assert.ok(!JSON.stringify(audits).includes("base64"));
    assert.ok(!JSON.stringify(audits).includes("dataUrl"));
    assert.deepEqual((await api(otherHeaders)).body, { signature: null, revision: 0 });
  });
  console.log(`${checks} doctor signature integration checks passed.`);
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
}

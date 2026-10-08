// Manual Plan 2 form proof. Run from server/ against the isolated local database
// It starts the feature client on localhost:5174, away from the Desktop app.
// The invitation provider is replaced locally; no email is sent.
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { hash } from "bcryptjs";

const database = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.equal(database.pathname, "/eopd_walkin_dev_20261006");
process.env.NODE_ENV = "test";
delete process.env.CLERK_PUBLISHABLE_KEY;
delete process.env.CLERK_SECRET_KEY;
process.env.PATIENT_ACCOUNT_PAIRING_SECRET = "3".repeat(64);

const [{ app }, { prisma }, { attemptPatientInvitation, isInvitationEligibleUser }, { walkInRegistrationSchema }] =
  await Promise.all([
    import("../../src/app.js"),
    import("../../src/config/prisma.js"),
    import("../../src/services/patientInvitationService.js"),
    import("../../src/common/validators/staffSchemas.js"),
  ]);

const clientRoot = resolve(process.cwd(), "../client");
const clientOrigin = "http://localhost:5174";
const htmlPath = resolve(clientRoot, "plan2-form-proof.html");
const jsxPath = resolve(clientRoot, "src/plan2-form-proof.jsx");
assert.ok(!existsSync(htmlPath) && !existsSync(jsxPath), "Proof page already exists");

const stamp = randomUUID().slice(0, 8);
const userIds = new Set();
const submitted = [];
let doctorId;
let server;
let appServer;
let browser;
let viteProcess;
let filesWritten = false;

async function createFixtures() {
  const staffRole = await prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } });
  const doctorRole = await prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } });
  const staff = await prisma.user.create({
    data: {
      email: `form-staff-${stamp}@eopd.test`,
      passwordHash: await hash("Plan2FormProof123!", 4),
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `FORM-${stamp}`,
          firstName: "Form",
          lastName: "Staff",
          contactNumber: "09170000001",
          position: "OPD Clerk",
        },
      },
    },
  });
  userIds.add(staff.id);
  const doctor = await prisma.user.create({
    data: {
      email: `form-doctor-${stamp}@eopd.test`,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          licenseNumber: `FORM-${stamp}`,
          firstName: "Form",
          lastName: "Doctor",
          contactNumber: "09170000002",
          specialization: "General Medicine",
        },
      },
    },
    include: { doctor: true },
  });
  userIds.add(doctor.id);
  doctorId = doctor.doctor.id;
  return staff.id;
}

function startHarness(staffId, apiBaseUrl, staffToken) {
  server = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", clientOrigin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "POST" || !req.url?.startsWith("/submit")) {
      res.writeHead(404).end(JSON.stringify({ message: "Not found" }));
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawInput = JSON.parse(Buffer.concat(chunks).toString());
      const input = walkInRegistrationSchema.parse(rawInput);
      const requestedOutcome = new URL(req.url, "http://localhost").searchParams.get("outcome");
      // The real API receives the exact form payload in test mode, where Clerk
      // sending is disabled. Substitute only the post-commit provider outcome.
      const apiResponse = await fetch(`${apiBaseUrl}/staff/walk-ins`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify(rawInput),
      });
      const apiResult = await apiResponse.json();
      if (!apiResponse.ok) throw new Error(apiResult.message);
      const { invitationSent: _discardedSent, invitationError: _discardedError, ...care } = apiResult;
      const appointment = await prisma.appointment.findUniqueOrThrow({
        where: { id: care.appointmentId },
        select: { patientId: true, patient: { select: { userId: true, user: { include: { role: true } } } } },
      });
      let invitation = { invitationSent: false };
      if (input.invitePatient) {
        const providerResult = requestedOutcome === "accepted"
          ? { sent: true }
          : requestedOutcome === "unknown"
            ? { sent: false, reason: "outcome-unknown" }
            : { sent: false, reason: "unavailable" };
        invitation = await attemptPatientInvitation({
          email: input.inviteEmail,
          clientOrigin,
          actorUserId: staffId,
          appointmentId: care.appointmentId,
          eligible: isInvitationEligibleUser(appointment.patient.user),
          sendInvitation: async () => providerResult,
        });
      }
      const persistedQueue = await prisma.queue.findFirst({
        where: { appointmentId: care.appointmentId },
        select: { queueNumber: true },
      });
      assert.equal(persistedQueue?.queueNumber, care.queueNumber);
      userIds.add(appointment.patient.userId);
      const result = { ...care, ...invitation };
      submitted.push({ input: rawInput, result, queueSaved: true, outcome: requestedOutcome });
      res.writeHead(201).end(JSON.stringify(result));
    } catch (error) {
      res.writeHead(500).end(JSON.stringify({ message: error.message }));
    }
  });
  server.listen(0, "127.0.0.1");
  return new Promise((resolveListening) => {
    server.once("listening", () => resolveListening(server.address().port));
  });
}

async function writeProofPage(port) {
  filesWritten = true;
  await writeFile(htmlPath, '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/src/plan2-form-proof.jsx"></script></body></html>');
  await writeFile(jsxPath, `
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { OptionalClerkProvider } from "./components/common/OptionalClerkProvider.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { WalkInRegistrationPage } from "./pages/common/WalkInRegistrationPage.jsx";
import "./styles.css";

window.__reviewOutcome = "accepted";
async function registerWalkInVisit(input) {
  const response = await fetch("http://127.0.0.1:${port}/submit?outcome=" + window.__reviewOutcome, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message);
  return body;
}

createRoot(document.getElementById("root")).render(
  <BrowserRouter><OptionalClerkProvider><AuthProvider>
    <WalkInRegistrationPage
      registerWalkInVisit={registerWalkInVisit}
      searchPatients={async () => []}
      loadDoctors={async () => [{ id: ${JSON.stringify(doctorId)}, name: "Form Doctor", specialization: "General Medicine" }]}
      allowPatientInvitation
    />
  </AuthProvider></OptionalClerkProvider></BrowserRouter>,
);
`);
}

async function startApi(staffEmail) {
  appServer = app.listen(0, "127.0.0.1");
  await new Promise((done) => appServer.once("listening", done));
  const apiBaseUrl = `http://127.0.0.1:${appServer.address().port}/api`;
  const response = await fetch(`${apiBaseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: staffEmail, password: "Plan2FormProof123!" }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`Fixture sign-in failed: ${body.message}`);
  return { apiBaseUrl, token: body.accessToken };
}

async function startFeatureClient() {
  viteProcess = spawn(process.execPath, [
    resolve(clientRoot, "node_modules/vite/bin/vite.js"),
    "--configLoader", "runner", "--host", "localhost", "--port", "5174",
  ], { cwd: clientRoot, env: { ...process.env, NODE_ENV: "development" }, stdio: "pipe" });
  let startupOutput = "";
  viteProcess.stdout.on("data", (chunk) => { startupOutput += chunk.toString(); });
  viteProcess.stderr.on("data", (chunk) => { startupOutput += chunk.toString(); });
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (viteProcess.exitCode !== null) throw new Error(`Feature client exited: ${startupOutput}`);
    try {
      const response = await fetch(`${clientOrigin}/plan2-form-proof.html`);
      if (response.ok && (await response.text()).includes("plan2-form-proof.jsx")) return;
    } catch { /* Keep waiting for the local server. */ }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`Feature client did not start: ${startupOutput}`);
}

async function submitCase(page, index, outcome) {
  await page.evaluate((next) => { globalThis.__reviewOutcome = next; }, outcome);
  await page.getByRole("button", { name: "New patient" }).click();
  await page.locator('input[name="firstName"]').fill("Form");
  await page.locator('input[name="lastName"]').fill(`Proof${index}${stamp}`);
  await page.locator('input[name="contactNumber"]').fill(`0917${String(Date.now() % 10000000).padStart(7, "0")}`);
  await page.locator('input[name="dateOfBirth"]').fill("1980-01-01");
  await page.locator('input[name="addressLine"]').fill("Balayan, Batangas");
  await page.locator('input[name="startTime"]').fill(`${String(8 + index).padStart(2, "0")}:00`);
  await page.locator('input[name="endTime"]').fill(`${String(8 + index).padStart(2, "0")}:30`);
  const email = outcome === "blank" ? "" : `proof-${stamp}-${index}@example.test`;
  if (email) await page.getByLabel("Patient email (optional)").fill(`  ${email}  `);
  await page.getByRole("button", { name: "Register and issue queue number" }).click();
  await page.getByText("Queue number issued").waitFor();
  const bodyText = await page.locator("body").innerText();
  assert.ok(!bodyText.includes(email) || !email);
  assert.equal(await page.getByLabel("Patient email (optional)").inputValue(), "");
  if (outcome === "accepted") {
    assert.match(bodyText, /Clerk accepted the invitation request/);
    assert.match(bodyText, /Email delivery is not confirmed/);
  }
  if (outcome === "unknown") assert.match(bodyText, /could not confirm whether Clerk accepted/);
  if (outcome === "failed") assert.match(bodyText, /invitation could not be confirmed/);
  if (outcome === "blank") assert.ok(!bodyText.includes("invitation request"));
  const actual = submitted.at(-1);
  assert.equal(actual.queueSaved, true);
  assert.equal(actual.input.invitePatient, Boolean(email));
  assert.equal(actual.input.inviteEmail, email || undefined);
  if (!email) assert.ok(!Object.hasOwn(actual.input, "inviteEmail"));
  if (email) assert.ok(!JSON.stringify(actual.result).includes(email));
  assert.ok(!Object.hasOwn(actual.input, "password"));
  await page.getByRole("button", { name: "Register another walk-in" }).click();
  assert.equal(await page.locator('input[name="firstName"]').inputValue(), "");
  return { case: outcome, queueSaved: actual.queueSaved, invitationRequested: actual.input.invitePatient,
    feedback: outcome === "blank" ? "none" : outcome, addressEchoed: false, reset: true };
}

try {
  const staffId = await createFixtures();
  const { apiBaseUrl, token } = await startApi(`form-staff-${stamp}@eopd.test`);
  const port = await startHarness(staffId, apiBaseUrl, token);
  await writeProofPage(port);
  await startFeatureClient();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const pageResponse = await page.goto(`${clientOrigin}/plan2-form-proof.html`);
  try {
    await page.getByRole("button", { name: "New patient" }).waitFor({ timeout: 10000 });
  } catch (error) {
    console.error({ pageStatus: pageResponse?.status(), pageErrors, body: (await page.locator("body").innerText()).slice(0, 600) });
    throw error;
  }
  const results = [];
  for (const [index, outcome] of ["blank", "accepted", "failed", "unknown"].entries()) {
    results.push(await submitCase(page, index, outcome));
  }
  assert.deepEqual(pageErrors, []);
  const invitationEmails = submitted.map(({ input }) => input.inviteEmail).filter(Boolean);
  const audits = await prisma.auditTrail.findMany({ where: { actorUserId: staffId } });
  assert.ok(audits.every((entry) => invitationEmails.every((email) => !JSON.stringify(entry).includes(email))));
  console.log(JSON.stringify({ results, savedVisits: submitted.length, auditAddressLeak: false,
    provider: "local substitute; no real invitation sent" }, null, 2));
} finally {
  await browser?.close();
  viteProcess?.kill();
  if (server) await new Promise((done) => server.close(done));
  if (appServer) await new Promise((done) => appServer.close(done));
  if (filesWritten) await Promise.all([rm(htmlPath, { force: true }), rm(jsxPath, { force: true })]);
  if (doctorId) {
    const appointments = await prisma.appointment.findMany({ where: { doctorId }, select: { patient: { select: { userId: true } } } });
    for (const appointment of appointments) userIds.add(appointment.patient.userId);
    await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: [...userIds] } } });
    await prisma.notification.deleteMany({ where: { userId: { in: [...userIds] } } });
    await prisma.priorityRequest.deleteMany({ where: { queue: { queueSession: { doctorId } } } });
    await prisma.queue.deleteMany({ where: { queueSession: { doctorId } } });
    await prisma.queueSession.deleteMany({ where: { doctorId } });
    await prisma.appointment.deleteMany({ where: { doctorId } });
  }
  await prisma.user.deleteMany({ where: { id: { in: [...userIds] } } });
  await prisma.$disconnect();
}

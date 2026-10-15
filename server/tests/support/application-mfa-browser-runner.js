// Local-only, interactive Clerk proof. This process keeps test credentials and
// the MFA probe token in memory; neither is passed through a shell command.
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";
import { chromium } from "@playwright/test";
import { createClerkClient } from "@clerk/backend";
import { totpAtStep } from "../../src/security/applicationMfaCrypto.js";

const serverRoot = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const repositoryRoot = resolve(serverRoot, "..");
const sourceRoot = process.env.EOPD_MFA_SOURCE_REPO ??
  join(homedir(), "Desktop", "e-OPD");
const sourceServer = dotenv.parse(readFileSync(join(sourceRoot, "server", ".env")));
const sourceClient = dotenv.parse(readFileSync(join(sourceRoot, "client", ".env")));
const fixtureName = process.argv[2];
const proofRole = process.argv[3] ?? "DOCTOR";
if (!/^eopd_mfa_browser_[a-f0-9]{12}$/.test(fixtureName ?? "")) {
  throw new Error("Use an existing disposable MFA browser fixture name.");
}
if (!["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "ADMIN"].includes(proofRole)) {
  throw new Error("Use one of the five e-OPD roles.");
}
if (!sourceServer.CLERK_SECRET_KEY?.startsWith("sk_test_") ||
    !sourceServer.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_") ||
    sourceClient.VITE_CLERK_PUBLISHABLE_KEY !== sourceServer.CLERK_PUBLISHABLE_KEY) {
  throw new Error("Matching Clerk development keys are required.");
}
const databaseUrl = new URL(sourceServer.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)) {
  throw new Error("The browser proof requires loopback PostgreSQL.");
}
databaseUrl.pathname = `/${fixtureName}`;
const probeToken = randomBytes(32).toString("hex");
const encryptionKey = randomBytes(32).toString("hex");
const apiOrigin = "http://127.0.0.1:4015";
const clientOrigin = "http://127.0.0.1:5175";
const children = [];
let browser;
let database;
let testClerkUserId;
const clerk = createClerkClient({
  secretKey: sourceServer.CLERK_SECRET_KEY,
  publishableKey: sourceServer.CLERK_PUBLISHABLE_KEY,
  telemetry: { disabled: true },
});

async function insertRow(table, row) {
  const columns = Object.keys(row);
  const identifiers = columns.map((column) => `"${column.replaceAll('"', '""')}"`);
  await database.query(
    `INSERT INTO "${table}" (${identifiers.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")})`,
    Object.values(row),
  );
}

async function createProofIdentity(role) {
  const tag = randomBytes(5).toString("hex");
  const email = `mfa-proof+clerk_test_${tag}_${role.toLowerCase()}@example.com`;
  const password = `MfaProof!${randomBytes(18).toString("base64url")}1aA`;
  const created = await clerk.users.createUser({
    emailAddress: [email],
    username: `mfa_proof_${tag}`,
    password,
    firstName: "MFA",
    lastName: "Proof",
    externalId: `eopd-mfa-proof-${tag}`,
    legalAcceptedAt: new Date(),
  });
  testClerkUserId = created.id;
  await clerk.emailAddresses.updateEmailAddress(created.primaryEmailAddressId, {
    verified: true,
  });
  const roleQuery = await database.query('SELECT id FROM "Role" WHERE code = $1', [role]);
  const roleId = roleQuery.rows[0]?.id;
  if (!roleId) throw new Error("The disposable fixture is missing a system role.");
  const userId = randomUUID();
  await insertRow("User", {
    id: userId,
    roleId,
    email,
    firebaseUid: `clerk:${created.id}`,
    status: "ACTIVE",
    isDemo: true,
    accountOrigin: "SELF_SIGNUP",
    emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(),
    termsVersion: "1.0",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const profileTable = {
    PATIENT: "PatientProfile",
    DOCTOR: "DoctorProfile",
    DOCTOR_SECRETARY: "DoctorSecretaryProfile",
    OPD_STAFF: "StaffProfile",
    ADMIN: "Administrator",
  }[role];
  const source = await database.query(`SELECT * FROM "${profileTable}" LIMIT 1`);
  if (!source.rows[0]) throw new Error("The disposable fixture is missing a sample role profile.");
  const profile = {
    ...source.rows[0],
    id: randomUUID(),
    userId,
    firstName: "MFA",
    lastName: "Proof",
    contactNumber: `0998${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  if ("employeeNumber" in profile) profile.employeeNumber = `MFA-${tag}`;
  if ("licenseNumber" in profile) profile.licenseNumber = `MFA-${tag}`;
  if ("contactNumberNormalized" in profile) profile.contactNumberNormalized = null;
  if ("hospitalPatientNumber" in profile) profile.hospitalPatientNumber = null;
  await insertRow(profileTable, profile);
  return { email, password, userId, clerkUserId: created.id };
}

function start(name, executable, args, cwd, env) {
  const child = spawn(executable, args, {
    cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push(child);
  // Startup diagnostics are redacted before leaving this process.
  let diagnostic = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => {
      diagnostic = (diagnostic + chunk.toString("utf8")).slice(-4000);
    });
  }
  child.on("exit", (code) => {
    if (code !== null && code !== 0) {
      const redacted = diagnostic
        .replaceAll(sourceServer.DATABASE_URL, "<database-url>")
        .replaceAll(sourceServer.CLERK_SECRET_KEY, "<clerk-secret>")
        .replaceAll(sourceServer.JWT_SECRET, "<jwt-secret>")
        .replace(/postgres(?:ql)?:\/\/\S+/g, "<database-url>")
        .replace(/sk_(?:test|live)_[A-Za-z0-9_-]+/g, "<clerk-secret>");
      console.error(`${name}_exit=${code} ${redacted.slice(-1000)}`);
    }
  });
  return child;
}

async function ready(url, child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error("A local test server exited during startup.");
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error("A local test server did not become ready.");
}

async function stop() {
  await browser?.close().catch(() => {});
  for (const child of children) child.kill();
  await database?.end().catch(() => {});
  if (testClerkUserId) {
    await clerk.users.deleteUser(testClerkUserId).catch(() => {
      console.error("temporary_clerk_user_cleanup=failed");
    });
  }
}

function safeStatus(value) {
  return Number.isInteger(value) ? value : "network-error";
}

function currentTotp(secret) {
  return totpAtStep(secret, Math.floor(Date.now() / 30_000));
}

function expectStatus(label, actual, expected) {
  console.log(`${label}=${safeStatus(actual)}`);
  if (actual !== expected) throw new Error(`${label} expected HTTP ${expected}, got ${actual}.`);
}

async function readClerkSession(page) {
  return page.evaluate(async () => {
    const clerk = globalThis.Clerk;
    return clerk?.user && clerk?.session ? {
      userId: clerk.user.id,
      sessionId: clerk.session.id,
      token: await clerk.session.getToken(),
    } : null;
  }).catch(() => null);
}

async function signInExistingProofUser(page, identity) {
  await page.goto(`${clientOrigin}/login`);
  const formReady = await page.locator("#login-identifier")
    .waitFor({ state: "visible", timeout: 8_000 })
    .then(() => true, () => false);
  if (!formReady) {
    const state = await page.evaluate(() => ({
      clerkSession: Boolean(globalThis.Clerk?.session),
      clerkLoaded: Boolean(globalThis.Clerk?.loaded),
    }));
    throw new Error(`Second sign-in form unavailable at ${new URL(page.url()).pathname}; ${JSON.stringify(state)}`);
  }
  await page.locator("#login-identifier").fill(identity.email);
  await page.locator("#login-password").fill(identity.password);
  await page.getByRole("button", { name: "Sign in with password" }).click();
  const deviceTrust = await page.locator("#login-second-factor")
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true, () => false);
  if (deviceTrust) {
    await page.locator("#login-second-factor").fill("424242");
    await page.getByRole("button", { name: "Verify and continue" }).click();
  }
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const session = await readClerkSession(page);
    if (session?.token) return session;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error("Clerk did not create a second test session.");
}

async function main() {
  const apiEnv = {
    ...process.env,
    NODE_ENV: "development",
    DATABASE_URL: databaseUrl.toString(),
    PORT: "4015",
    CLIENT_URL: clientOrigin,
    JWT_SECRET: sourceServer.JWT_SECRET,
    CLERK_PUBLISHABLE_KEY: sourceServer.CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: sourceServer.CLERK_SECRET_KEY,
    STORAGE_DRIVER: "local",
    PHILSMS_API_TOKEN: "",
    EOPD_APPLICATION_MFA_RELEASE: "enabled",
    EOPD_APPLICATION_MFA_LOCAL_PROBE: "enabled",
    EOPD_APPLICATION_MFA_PROBE_TOKEN: probeToken,
    MFA_ENCRYPTION_KEY: encryptionKey,
  };
  delete apiEnv.EOPD_RELEASE_TARGET;
  delete apiEnv.EOPD_DEFENSE_PREVIEW;
  delete apiEnv.VERCEL;
  delete apiEnv.PAYMONGO_SECRET_KEY;
  delete apiEnv.PAYMONGO_PUBLIC_KEY;
  delete apiEnv.PAYMONGO_WEBHOOK_SECRET;
  const clientEnv = {
    ...process.env,
    NODE_ENV: "development",
    VITE_API_URL: `${apiOrigin}/api`,
    VITE_CLERK_PUBLISHABLE_KEY: sourceClient.VITE_CLERK_PUBLISHABLE_KEY,
    VITE_APPLICATION_MFA_RELEASE: "enabled",
  };
  delete clientEnv.EOPD_RELEASE_TARGET;
  delete clientEnv.EOPD_DEFENSE_PREVIEW;
  delete clientEnv.VERCEL;
  const api = start("api", process.execPath,
    [join(serverRoot, "node_modules", "tsx", "dist", "cli.mjs"), "src/server.js"],
    serverRoot, apiEnv);
  await ready(`${apiOrigin}/api/health`, api);
  const client = start("client", process.execPath,
    [join(repositoryRoot, "client", "node_modules", "vite", "bin", "vite.js"),
      "--host", "127.0.0.1", "--port", "5175", "--strictPort"],
    join(repositoryRoot, "client"), clientEnv);
  await ready(`${clientOrigin}/login`, client);

  database = new pg.Client({ connectionString: databaseUrl.toString() });
  await database.connect();
  const identity = await createProofIdentity(proofRole);
  browser = await chromium.launch({ channel: "chrome", headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("**/api/auth/mfa/**", (route) => {
    if (new URL(route.request().url()).origin !== apiOrigin) return route.continue();
    return route.continue({ headers: {
      ...route.request().headers(),
      "x-eopd-mfa-probe-token": probeToken,
    } });
  });
  await page.goto(`${clientOrigin}/login`);
  await page.locator("#login-identifier").fill(identity.email);
  await page.locator("#login-password").fill(identity.password);
  await page.getByRole("button", { name: "Sign in with password" }).click();
  console.log(`clerk_test_signin_started=${proofRole}`);
  const needsDeviceTrust = await page.locator("#login-second-factor")
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true, () => false);
  if (needsDeviceTrust) {
    await page.locator("#login-second-factor").fill("424242");
    await page.getByRole("button", { name: "Verify and continue" }).click();
    console.log("clerk_device_trust_test_code_submitted=true");
  }

  const deadline = Date.now() + 10_000;
  let clerkUserId;
  let clerkToken;
  let firstSessionId;
  while (Date.now() < deadline && !page.isClosed()) {
    const session = await readClerkSession(page);
    if (session?.userId && session?.token) {
      clerkUserId = session.userId;
      clerkToken = session.token;
      firstSessionId = session.sessionId;
      break;
    }
    if (await page.getByText("This account still requires Clerk-managed MFA.",
      { exact: false }).count().catch(() => 0)) {
      console.log("signin_blocked=legacy_clerk_mfa_mismatch");
      return;
    }
    await new Promise((done) => setTimeout(done, 1000));
  }
  if (!clerkUserId) {
    const alert = await page.locator('[role="alert"]').first().textContent().catch(() => "");
    const details = await page.evaluate(() => ({
      clerkGlobal: Boolean(globalThis.Clerk),
      clerkLoaded: Boolean(globalThis.Clerk?.loaded),
      clerkSession: Boolean(globalThis.Clerk?.session),
      signInStatus: globalThis.Clerk?.client?.signIn?.status ?? null,
      emailCodePrompt: globalThis.document.body.innerText.includes("email verification code"),
      factorPrompt: globalThis.document.body.innerText.includes("Two-step verification"),
      migrationPrompt: globalThis.document.body.innerText.includes("Clerk-managed MFA"),
      heading: globalThis.document.querySelector("h1,h2")?.textContent?.trim() ?? "",
    })).catch(() => ({}));
    console.log(`signin_result=not_completed path=${new URL(page.url()).pathname} alert=${alert?.slice(0, 200) ?? ""} state=${JSON.stringify(details)}`);
    return;
  }
  const linked = await database.query(`
    SELECT r.code AS role FROM "User" u JOIN "Role" r ON r.id = u."roleId"
    WHERE u."firebaseUid" = $1 AND u.status = 'ACTIVE'
  `, [`clerk:${clerkUserId}`]);
  const role = linked.rows[0]?.role;
  if (!role) throw new Error("The signed-in Clerk account is not linked in the disposable fixture.");
  console.log(`clerk_session_role=${role}`);

  const request = (path, options = {}) => fetch(`${apiOrigin}/api${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${clerkToken}`,
      "x-eopd-mfa-probe-token": probeToken,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const before = await request("/auth/me");
  expectStatus("protected_before_mfa", before.status, role === "PATIENT" ? 200 : 403);
  const rolePath = {
    PATIENT: "/patient/profile",
    DOCTOR: "/doctor/profile",
    DOCTOR_SECRETARY: "/doctor/profile",
    OPD_STAFF: "/staff/profile",
    ADMIN: "/admin/users",
  }[role];
  const roleBefore = await request(rolePath);
  expectStatus("role_route_before_mfa", roleBefore.status, role === "PATIENT" ? 200 : 403);
  const anonymous = await fetch(`${apiOrigin}/api${rolePath}`);
  expectStatus("role_route_without_clerk_token", anonymous.status, 401);
  const closedProbe = await fetch(`${apiOrigin}/api/auth/mfa/status`, {
    headers: { Authorization: `Bearer ${clerkToken}` },
  });
  expectStatus("mfa_endpoint_without_local_probe_token", closedProbe.status, 503);
  const status = await request("/auth/mfa/status");
  console.log(`mfa_status=${safeStatus(status.status)}`);
  if (status.ok) {
    const state = await status.json();
    console.log(`mfa_enrolled=${Boolean(state.enrolled)} verified=${Boolean(state.sessionVerified)}`);
  }

  await page.goto(`${clientOrigin}/account/mfa-enrollment`);
  await page.getByRole("button", { name: "Show setup code" }).click();
  const secret = (await page.locator("section p.font-mono").textContent())?.trim();
  if (!/^[A-Z2-7]{32}$/.test(secret ?? "")) {
    throw new Error("The app did not display a valid authenticator setup key.");
  }
  console.log("authenticator_setup_visible=true");
  const validCode = currentTotp(secret);
  const wrongCode = validCode === "000000" ? "999999" : "000000";
  const wrong = await request("/auth/mfa/confirm", {
    method: "POST", body: JSON.stringify({ code: wrongCode }),
  });
  expectStatus("wrong_enrollment_code", wrong.status, 400);
  const stillBlocked = await request(rolePath);
  expectStatus("role_route_after_wrong_code", stillBlocked.status,
    role === "PATIENT" ? 200 : 403);

  await page.locator("#application-mfa-code").fill(currentTotp(secret));
  const confirmResult = page.waitForResponse((response) =>
    response.url() === `${apiOrigin}/api/auth/mfa/confirm` &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  const confirmResponse = await confirmResult;
  console.log(`enrollment_confirm_http=${safeStatus(confirmResponse.status())}`);
  if (!confirmResponse.ok()) {
    const alert = await page.locator('[role="alert"]').first().textContent().catch(() => "");
    console.log(`enrollment_alert=${alert?.slice(0, 200) ?? ""}`);
    return;
  }
  const recoverySection = page.locator("section").filter({
    hasText: "Save your recovery codes now",
  }).last();
  await recoverySection.waitFor({ timeout: 20_000 });
  const recoveryCodes = await recoverySection.locator(".font-mono span").allTextContents();
  if (recoveryCodes.length !== 10) throw new Error("The UI did not show ten recovery codes.");
  console.log(`enrollment_confirmed=true recovery_codes=${recoveryCodes.length}`);
  await recoverySection.getByRole("checkbox").check();
  await recoverySection.getByRole("button", { name: "Continue" }).click();

  const after = await request("/auth/me");
  const roleAfter = await request(rolePath);
  expectStatus("protected_after_mfa", after.status, 200);
  expectStatus("role_route_after_mfa", roleAfter.status, 200);
  const otherRolePath = {
    PATIENT: "/admin/users",
    DOCTOR: "/staff/profile",
    DOCTOR_SECRETARY: "/admin/users",
    OPD_STAFF: "/doctor/profile",
    ADMIN: "/patient/profile",
  }[role];
  const crossRole = await request(otherRolePath);
  expectStatus("cross_role_route", crossRole.status, 403);
  const replay = await request("/auth/mfa/verify", {
    method: "POST", body: JSON.stringify({ code: currentTotp(secret) }),
  });
  expectStatus("replayed_authenticator_code", replay.status, 400);

  await page.goto(`${clientOrigin}/account/mfa-enrollment`);
  const revokeResult = page.waitForResponse((response) =>
    response.url() === `${apiOrigin}/api/auth/mfa/revoke` &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  const revokeResponse = await revokeResult;
  expectStatus("signout_revoke_http", revokeResponse.status(), 200);
  await page.waitForURL("**/login", { timeout: 15_000 });
  const oldToken = await request("/auth/me");
  const assurance = await database.query(`
    SELECT "revokedAt" FROM "UserMfaSession"
    WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 1
  `, [identity.userId]);
  console.log(`old_token_after_signout=${safeStatus(oldToken.status)}`);
  if (![401, 403].includes(oldToken.status)) {
    throw new Error("The signed-out token still has protected access.");
  }
  if (!assurance.rows[0]?.revokedAt) throw new Error("The first MFA session was not revoked.");
  console.log("app_assurance_revoked=true");

  const second = await signInExistingProofUser(page, identity);
  if (second.userId !== clerkUserId || second.sessionId === firstSessionId) {
    throw new Error("Clerk did not create a distinct second session for the same account.");
  }
  clerkToken = second.token;
  console.log("second_clerk_session_distinct=true");
  const recoveryBefore = await request(rolePath);
  expectStatus("new_session_before_recovery", recoveryBefore.status, 403);
  await page.goto(`${clientOrigin}/account/mfa-enrollment`);
  await page.getByRole("button", { name: "Use a recovery code" }).click();
  await page.locator("#application-mfa-code").fill(recoveryCodes[0]);
  const recoveryResult = page.waitForResponse((response) =>
    response.url() === `${apiOrigin}/api/auth/mfa/recover` &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  const recoveryResponse = await recoveryResult;
  expectStatus("recovery_code_http", recoveryResponse.status(), 200);
  const recoveryAfter = await request(rolePath);
  expectStatus("new_session_after_recovery", recoveryAfter.status, 200);
  const recoveryReplay = await request("/auth/mfa/recover", {
    method: "POST", body: JSON.stringify({ code: recoveryCodes[0] }),
  });
  expectStatus("replayed_recovery_code", recoveryReplay.status, 400);

  const actionPath = role === "ADMIN" ? "/admin/users" : rolePath;
  const actionMethod = role === "ADMIN" ? "POST" : "PUT";
  const protectedAction = () => request(actionPath, {
    method: actionMethod, body: "{}",
  });
  const recentAction = await protectedAction();
  expectStatus("sensitive_action_with_fresh_step_up", recentAction.status, 400);
  await database.query(`
    UPDATE "UserMfaSession" SET "stepUpAt" = $1
    WHERE "userId" = $2 AND "clerkSessionId" = $3
  `, [new Date(Date.now() - 11 * 60_000), identity.userId, second.sessionId]);
  const staleAction = await protectedAction();
  expectStatus("sensitive_action_with_stale_step_up", staleAction.status, 403);
  const staleBody = await staleAction.json();
  if (staleBody.details?.code !== "APPLICATION_MFA_STEP_UP_REQUIRED") {
    throw new Error("Sensitive action did not fail at the application MFA gate.");
  }

  const factor = await database.query(`
    SELECT "lastAcceptedStep" FROM "UserMfaFactor" WHERE "userId" = $1
  `, [identity.userId]);
  const lastStep = Number(factor.rows[0]?.lastAcceptedStep);
  if (!Number.isSafeInteger(lastStep)) throw new Error("MFA factor has no accepted time step.");
  while (Math.floor(Date.now() / 30_000) <= lastStep) {
    await new Promise((done) => setTimeout(done, 300));
  }
  const stepUp = await request("/auth/mfa/step-up", {
    method: "POST", body: JSON.stringify({ code: currentTotp(secret) }),
  });
  expectStatus("new_authenticator_step_up", stepUp.status, 200);
  const renewedAction = await protectedAction();
  expectStatus("sensitive_action_after_step_up", renewedAction.status, 400);

  await clerk.sessions.revokeSession(second.sessionId);
  const revokedClerkSession = await request(rolePath);
  expectStatus("external_clerk_revocation", revokedClerkSession.status, 401);
  const revokedAssurance = await database.query(`
    SELECT "revokedAt" FROM "UserMfaSession"
    WHERE "userId" = $1 AND "clerkSessionId" = $2
  `, [identity.userId, second.sessionId]);
  if (!revokedAssurance.rows[0]?.revokedAt) {
    throw new Error("External Clerk revocation did not revoke local MFA assurance.");
  }
  console.log("external_assurance_revoked=true");
}

try {
  await main();
} catch (error) {
  const first = error.errors?.[0];
  const detail = (first?.longMessage ?? first?.message ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "<email>")
    .replace(/sk_(?:test|live)_[A-Za-z0-9_-]+/g, "<clerk-secret>");
  const firstLine = (detail || error.message || "").split("\n")[0]
    .replace(/\b[A-Z2-7]{32}\b/g, "<authenticator-secret>");
  console.error(`browser_proof_failed=${first?.code ?? error.code ?? error.name ?? "unknown"} ${firstLine.slice(0, 300)}`);
  process.exitCode = 1;
} finally {
  await stop();
}

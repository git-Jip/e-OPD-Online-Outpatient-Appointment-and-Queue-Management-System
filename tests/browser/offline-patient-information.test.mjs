// Runs the production app with a service worker and an encrypted device vault.
// Every patient and API response in this fixture is fictional.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createRequire } from "node:module";
import console from "node:console";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const client = path.join(root, "client");
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-offline-patient-information-"));
const dist = path.join(temporaryDirectory, "dist");
const { build } = await import(pathToFileURL(path.join(client, "node_modules/vite/dist/node/index.js")));
const sharp = createRequire(path.join(root, "server/package.json"))("sharp");
const pictureBytes = await sharp({ create: { width: 256, height: 256, channels: 3, background: "#26784c" } }).webp().toBuffer();
const pictureData = { picture: { dataUrl: `data:image/webp;base64,${pictureBytes.toString("base64")}` }, revision: 1 };
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const previousDate = new Date(`${today}T00:00:00Z`);
previousDate.setUTCDate(previousDate.getUTCDate() - 1);
const yesterday = previousDate.toISOString().slice(0, 10);
const doctor = { id: randomUUID(), name: "Fictional Doctor", firstName: "Fictional", lastName: "Doctor",
  specialization: "INTERNAL MEDICINE", roomNumber: "101", licenseNumber: "FICTIONAL-PRC", isAcceptingAppointments: true };
doctor.profilePicture = { doctorId: doctor.id, revision: 1, mimeType: "image/webp", width: 256, height: 256 };
const patient = { id: randomUUID(), name: "Fictional Patient", contactNumber: "09123456789", dateOfBirth: "1990-01-01",
  addressLine: "Saved clinic address", gender: "Female", hasOnlineAccount: false };
const fixtures = {};
for (const role of ["doctor", "secretary"]) {
  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    const key = `${role}-${bookingPath}`;
    const user = { id: randomUUID(), role: role === "doctor" ? "DOCTOR" : "DOCTOR_SECRETARY", displayName: `Fictional ${role}`,
      email: `${key}@example.test`, firstName: "Fictional", lastName: role, profileComplete: true, mfa: { accessBlocked: false } };
    if (role === "doctor") user.profilePicture = doctor.profilePicture;
    const session = { id: randomUUID(), doctorId: doctor.id, queueDate: today, status: "OPEN", currentlyServingNumber: 1 };
    const visit = { id: randomUUID(), patient, doctor, appointmentDate: today, bookingPath, source: "WALK_IN",
      status: "IN_CONSULTATION", reasonForVisit: "Fictional concern", diagnosis: null, startTime: "09:00", endTime: "09:30",
      createdAt: new Date().toISOString(), queue: { id: randomUUID(), lane: bookingPath, queueNumber: 1,
        status: "SERVING", boardPosition: 1, session } };
    const history = { ...visit, id: randomUUID(), status: "COMPLETED", appointmentDate: yesterday, diagnosis: "Saved clinic diagnosis",
      queue: { ...visit.queue, id: randomUUID(), status: "COMPLETED", session: { ...session, id: randomUUID(), queueDate: yesterday } } };
    fixtures[key] = { role, user, visit, history, session, receipts: new Map(), writes: 0,
      versions: { [`appointment:${visit.id}`]: "visit-v1", [`queue:${visit.queue.id}`]: "queue-v1", [`queueSession:${session.id}`]: "session-v1" } };
  }
}
function snapshot(fixture) {
  return [
    { url: "/doctor/profile", params: {}, data: { profile: { ...doctor, role: fixture.user.role, assignedDoctor: doctor } } },
    { url: "/doctor/profile/picture", params: {}, data: { picture: doctor.profilePicture, revision: 1, storageConfigured: true } },
    { url: `/doctors/${doctor.id}/picture`, params: { revision: "1" }, data: pictureData },
    { url: "/doctor/schedules", params: {}, data: { schedules: [] } },
    { url: "/doctor/unavailability", params: {}, data: { exceptions: [] } },
    { url: "/doctor/appointments", params: {}, data: { appointments: [fixture.visit, fixture.history] } },
    { url: "/doctor/patients", params: {}, data: { patients: [{ ...patient, visitHistory: [fixture.history], latestAppointment: fixture.visit }] } },
    ...["medical-requests", "priority-requests"].map(endpoint => ({ url: `/doctor/${endpoint}`, params: {}, data: { requests: [] } })),
    ...["price-rules", "managed-price-rules"].map(endpoint => ({ url: `/doctor/${endpoint}`, params: {}, data: { priceRules: [] } })),
    { url: "/doctor/managed-concerns", params: {}, data: { concerns: [] } },
    { url: "/doctor/payments", params: {}, data: { payments: [] } },
    { url: "/doctor/certificates", params: {}, data: { certificates: [], counts: { DRAFT: 0, READY_FOR_RELEASE: 0, ISSUED: 0 } } },
    { url: "/doctor/certificates/patients", params: {}, data: { patients: [], doctor, signature: null } },
    { url: "/doctor/profile/signature", params: {}, data: { signature: null, revision: 0 } },
    { url: "/notifications", params: {}, data: { notifications: [], unreadCount: 0 } },
    { url: "/doctor-specializations", params: {}, data: { specializations: [] } },
  ];
}
const fakeAuth = `
  export const isSupabaseConfigured=true;
  export const supabaseUrl='https://fictional.example.test';
  export const supabasePublishableKey='fictional';
  const users=${JSON.stringify(Object.fromEntries(Object.entries(fixtures).map(([key, value]) => [key, value.user])))};
  const key=localStorage.getItem('fixtureCase');
  const session={access_token:'fixture-'+key,user:users[key]};
  export const supabase={auth:{
    getSession:async()=>({data:{session},error:null}),
    onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
    signOut:async()=>({error:null}),
  }};
`;
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml" };
const requests = [];
let browser, server;
try {
  const originalCwd = process.cwd();
  try {
    process.chdir(client);
    await build({ root: client, configFile: path.join(client, "vite.config.js"), logLevel: "warn",
      define: { "import.meta.env.VITE_API_URL": JSON.stringify("/api") }, build: { outDir: dist, emptyOutDir: true },
      plugins: [{ name: "offline-patient-information-fixture", enforce: "pre",
        load(id) {
          if (id.replaceAll("\\", "/").endsWith("/config/supabase.js")) return fakeAuth;
          if (id === "/__offlinePatientFixture.js") return "import * as engine from '/src/services/pwaOffline/index.js';globalThis.offlineEngine=engine;";
        },
        resolveId(id) { if (id === "/__offlinePatientFixture.js") return id; },
        transformIndexHtml: { order: "pre", handler() { return [{ tag: "script", attrs: { type: "module", src: "/__offlinePatientFixture.js" }, injectTo: "body" }]; } },
      }],
    });
  } finally { process.chdir(originalCwd); }
  server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://fixture.test");
      if (url.pathname.startsWith("/api/")) {
        const endpoint = url.pathname.slice(4);
        requests.push(endpoint);
        const key = req.headers.authorization?.replace("Bearer fixture-", "");
        const fixture = fixtures[key];
        let data;
        if (endpoint === "/health") data = { status: "ok", service: "e-OPD API" };
        else if (!fixture) throw new Error("Missing fixture identity.");
        else if (endpoint === "/auth/supabase/sync" || endpoint === "/auth/me") data = { user: fixture.user, redirectPath: `/${fixture.role}/dashboard` };
        else if (endpoint === "/pwa/bootstrap") data = { user: fixture.user,
          grant: { token: `grant-${key}`, userId: fixture.user.id, role: fixture.user.role, doctorId: doctor.id,
            deviceId: randomUUID(), expiresAt: new Date(Date.now() + 3600000).toISOString() },
          snapshot: { preparedAt: new Date().toISOString(), doctors: [doctor], sessions: [fixture.session],
            versions: fixture.versions, responses: snapshot(fixture) } };
        else if (endpoint === "/doctor/appointments") {
          let appointments = [fixture.visit, fixture.history];
          const selectedDate = url.searchParams.get("date") ?? (url.searchParams.get("view") === "TODAY" ? today : null);
          if (selectedDate) appointments = appointments.filter(visit => visit.appointmentDate === selectedDate);
          if (url.searchParams.get("scope") === "ACTIVE") appointments = appointments.filter(visit => visit.status !== "COMPLETED");
          if (url.searchParams.get("scope") === "CLOSED") appointments = appointments.filter(visit => visit.status === "COMPLETED");
          data = { appointments, summary: { total: appointments.length } };
        } else if (endpoint === "/pwa/actions") {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const { action } = JSON.parse(Buffer.concat(chunks).toString());
          assert.equal(fixture.role, "doctor");
          assert.equal(action.url, `/doctor/appointments/${fixture.visit.id}/diagnosis`);
          assert.deepEqual(action.data, { finishConsultation: true });
          data = fixture.receipts.get(action.id);
          if (!data) {
            fixture.visit.status = "COMPLETED";
            fixture.visit.queue.status = "COMPLETED";
            fixture.session.currentlyServingNumber = null;
            fixture.writes++;
            data = { status: "applied", actionId: action.id, response: { status: 200, data: { appointment: fixture.visit } },
              mapping: {}, versions: fixture.versions };
            fixture.receipts.set(action.id, data);
          }
        } else data = snapshot(fixture).find(record => record.url === endpoint)?.data ?? {};
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify(data));
        return;
      }
      if (url.pathname.startsWith("/socket.io")) { res.writeHead(404); res.end(); return; }
      const requested = path.join(dist, decodeURIComponent(url.pathname));
      const filename = path.extname(requested) ? requested : path.join(dist, "index.html");
      res.writeHead(200, { "Content-Type": mime[path.extname(filename)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(await fs.readFile(filename));
    } catch (error) { res.writeHead(500, { "Content-Type": "application/json" }); res.end(JSON.stringify({ message: error.message })); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const errors = [];
  for (const [key, fixture] of Object.entries(fixtures)) {
    const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 1280, height: 900 } });
    await context.addInitScript(value => globalThis.localStorage.setItem("fixtureCase", value), key);
    await context.route("**/*", route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    const module = fixture.visit.bookingPath === "SCHEDULE" ? "queue" : "appointments";
    await page.goto(`${origin}/${fixture.role}/${module}`);
    await expect(page.getByRole("button", { name: patient.name, exact: true })).toBeVisible({ timeout: 30000 });
    await page.waitForFunction(() => Boolean(globalThis.offlineEngine?.getPwaOfflineStatus().expiresAt));
    await page.evaluate(async () => { await globalThis.navigator.serviceWorker.ready; });
    await page.waitForFunction(() => Boolean(globalThis.navigator.serviceWorker.controller));
    await context.setOffline(true);
    async function openPatient() {
      await page.getByRole("button", { name: patient.name, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: patient.name, exact: true });
      await expect(dialog.getByText(patient.addressLine, { exact: true })).toBeVisible();
      await expect(dialog.getByText("Saved clinic diagnosis", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
    }
    await openPatient();
    if (fixture.role === "doctor") {
      await expect(page.getByRole("button", { name: "Record diagnosis", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Finish", exact: true }).click();
      await page.waitForFunction(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount === 1);
    }
    await page.reload();
    await expect(page.getByRole("heading", { name: "Connection unavailable", exact: true })).toHaveCount(0);
    if (fixture.role === "doctor") {
      await expect(page.getByRole("img", { name: /^Profile picture of Fictional doctor/ })).toBeVisible();
    }
    if (fixture.role === "doctor" && module === "appointments") {
      await page.getByRole("button", { name: "History", exact: true }).click();
      await expect(page.getByRole("button", { name: patient.name, exact: true })).toHaveCount(2);
      await page.getByRole("button", { name: patient.name, exact: true }).first().click();
      await expect(page.getByRole("dialog", { name: patient.name, exact: true }).getByText(patient.addressLine, { exact: true })).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    } else if (fixture.role === "doctor" && module === "queue") {
      await expect(page.getByRole("button", { name: patient.name, exact: true })).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "No patients in this queue", exact: true })).toBeVisible();
      await page.getByLabel("Queue date", { exact: true }).fill(yesterday);
      await openPatient();
    } else {
      await openPatient();
    }
    if (fixture.role === "secretary" && module === "queue") {
      await page.getByRole("tab", { name: "History", exact: true }).click();
      await expect(page.getByLabel("Visit date", { exact: true })).toHaveValue(yesterday);
      await openPatient();
    }
    assert.equal(await page.evaluate(() => globalThis.offlineEngine.getPwaOfflineStatus().pendingCount), fixture.role === "doctor" ? 1 : 0);
    if (fixture.role === "doctor") {
      await page.getByRole("button", { name: "Open profile menu", exact: true }).click();
      await page.getByRole("menuitem", { name: "Profile", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Profile picture", exact: true })).toBeVisible();
      await expect(page.getByRole("img", { name: /^Profile picture of Fictional doctor/ })).toHaveCount(2);
      await expect(page.getByLabel("Choose profile picture", { exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Profile photo options", exact: true }).click();
      await expect(page.getByRole("menuitem", { name: "Change photo", exact: true })).toBeDisabled();
      await expect(page.getByRole("menuitem", { name: "Remove photo", exact: true })).toBeDisabled();
      await page.keyboard.press("Escape");
      const cacheUrls = await page.evaluate(async () => (await Promise.all((await globalThis.caches.keys()).map(async key =>
        (await (await globalThis.caches.open(key)).keys()).map(request => request.url)))).flat());
      assert(!cacheUrls.some(url => url.includes("/api/")), "Private images must stay out of the public service-worker cache.");
    }
    await context.setOffline(false);
    if (fixture.role === "doctor") {
      await page.waitForFunction(() => {
        const status = globalThis.offlineEngine.getPwaOfflineStatus();
        return status.pendingCount === 0 && !status.syncing;
      });
      assert.equal(fixture.writes, 1);
      assert.equal(fixture.visit.diagnosis, null);
      if (module === "queue") {
        // Stop fixture refreshes before simulating a successful photo-removal response.
        await page.waitForLoadState("networkidle");
        await context.setOffline(true);
        const cleared = await page.evaluate(async id => {
          const engine = globalThis.offlineEngine;
          await engine.cachePwaResponse({ method: "delete", url: "/doctor/profile/picture" },
            { picture: null, revision: 2, storageConfigured: true });
          const identity = await engine.getPwaCachedResponse({ url: "/auth/me" });
          let oldPictureAvailable = false;
          try {
            await engine.getPwaCachedResponse({ url: `/doctors/${id}/picture`, params: { revision: 1 } });
            oldPictureAvailable = true;
          } catch { /* A removed picture must no longer be available offline. */ }
          return { picture: identity.user.profilePicture, oldPictureAvailable };
        }, doctor.id);
        assert.deepEqual(cleared, { picture: null, oldPictureAvailable: false });
        await page.reload();
        await expect(page.getByRole("heading", { name: "Profile picture", exact: true })).toBeVisible();
        await expect(page.getByRole("img", { name: /^Profile picture of/ })).toHaveCount(0);
      }
    }
    await context.close();
    console.log(`PASS ${key} patient information offline, reload, and consultation completion.`);
  }
  assert.deepEqual(errors, []);
  assert(!requests.some(endpoint => /^\/doctor\/appointments\/[^/]+\/patient$/.test(endpoint)));
  console.log("Doctor and secretary patient information works offline in both booking views. Doctor Finish without diagnosis survives reload and synchronizes once in both lanes.");
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  // This directory was created above solely for this fixture's build.
  assert(path.resolve(temporaryDirectory).startsWith(path.resolve(os.tmpdir()) + path.sep));
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}

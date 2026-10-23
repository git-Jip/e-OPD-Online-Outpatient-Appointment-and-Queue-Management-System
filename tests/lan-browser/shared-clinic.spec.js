import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createQueueFixture } from "../../server/tests/integration/support/lan-queue-fixture.js";
import { createLanApp } from "../../server/src/lan/app.js";
import { createQueueRouter } from "../../server/src/lan/queue/routes.js";
import { createPreparationRouter } from "../../server/src/lan/preparation/routes.js";
import { attachQueueRealtime } from "../../server/src/lan/queue/realtime.js";
import { syncFixture } from "../../server/tests/integration/support/lan-sync-fixture.js";
import { createCloudApplication } from "../../server/src/clinic-outage/application/coordinator.js";
import { createCloudHandover } from "../../server/src/clinic-outage/handover.js";
import { createLocalHandover } from "../../server/src/lan/authority/handover.js";

// This browser proof uses Chrome's secure loopback context. Trusted DNS/TLS is
// separately tested with strict certificate clients; physical clinic trust is
// still an installation qualification, never bypassed with browser flags.
test("prepared LAN devices share queue, diagnosis, bills, cash and draft registrations with safe lost-response recovery", async ({ browser }) => {
  test.setTimeout(180000);
  let handler = (_req, res) => { res.statusCode = 503; res.end(); };
  const server = createServer((req, res) => {
    if (["/client/src/lan/device.js", "/shared/lanProtocol.js"].includes(req.url)) {
      void readFile(new URL(`../../${req.url.slice(1)}`, import.meta.url)).then(body => { res.setHeader("Content-Type", "text/javascript"); res.end(body); });
      return;
    }
    handler(req, res);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const cloudPage = createServer((_req, res) => { res.setHeader("Content-Type", "text/html"); res.end("<!doctype html><title>Synthetic other origin</title>"); });
  await new Promise(resolve => cloudPage.listen(0, "127.0.0.1", resolve));
  const otherOrigin = `http://127.0.0.1:${cloudPage.address().port}`;
  let x, closeRealtime, rejectDraftStorage = false;
  const contexts = [], external = [], errors = [], socketEvents = [], throttled = [];
  try {
    x = await createQueueFixture({ origin, autoTakeover: false, beforePrepare: async ({ cloud, f }) => {
      await cloud.prisma.paymentRecord.deleteMany({ where: { appointmentId: f.ids.appointment } });
    } });
    const gated = x.withDatabase(x.local.prisma.$extends({ query: { localOperation: { create({ args, query }) {
      if (rejectDraftStorage && args.data.kind === "LOCAL_REGISTRATION_DRAFT_SAVED") {
        throw Object.assign(new Error("Synthetic journal storage failure"), { code: "P2028" });
      }
      return query(args);
    } } } }));
    const transport = syncFixture(x), storage = { ...transport.storage, keys: new Map([...transport.storage.keys, ...x.queueOptions.storage.keys]) };
    const cloudHandover = createCloudHandover({ database: x.cloud.prisma, signer: x.f.signer, storage, coverageHash: x.queueOptions.coverageHash,
      qualify: async () => x.queueOptions.coverageHash, now: () => x.at });
    const handover = createLocalHandover({ ...x.queueOptions, wall: () => x.at, exchange: (path, input) => cloudHandover[path.split("/").at(-1)](input) });
    handler = createLanApp({ origin, staticRoot: fileURLToPath(new URL("../../client/dist", import.meta.url)),
      database: { probe: async () => {}, prisma: x.local.prisma }, access: x.access,
      preparation: createPreparationRouter({ access: x.access, store: x.store, lifecycle: x.lifecycle, handover, origin }),
      queue: createQueueRouter({ queue: gated.queue, origin }) });
    // Only this loopback test server acts as a trusted proxy. Give each browser
    // its own synthetic LAN address; production keeps trust proxy disabled.
    handler.set("trust proxy", "loopback");
    closeRealtime = attachQueueRealtime(server, { access: gated.access, queue: gated.queue, origin, isAlive: () => true });
    async function preparedPage(actor) {
      const context = await browser.newContext({ extraHTTPHeaders: { "X-Forwarded-For": `192.0.2.${contexts.length + 1}` } }); contexts.push(context);
      const page = await context.newPage();
      page.on("websocket", socket => socket.on("framereceived", frame => { if (String(frame.payload).includes('"queue:changed"')) socketEvents.push(String(frame.payload)); }));
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => { if (response.status() === 429) throttled.push(new URL(response.url()).pathname); });
      await page.route("**/*", route => {
        if (route.request().url().startsWith(`${origin}/`)) return route.continue();
        external.push(route.request().url()); return route.abort();
      });
      await page.exposeFunction("syntheticPrepare", input => x.onlinePrepare(actor, input));
      await page.goto(origin);
      await expect(page.getByRole("heading", { name: "Clinic workspace" })).toBeVisible();
      await page.evaluate(async input => {
        const device = await import("/client/src/lan/device.js");
        await device.prepareDevice({ ...input, onlinePrepare: globalThis.syntheticPrepare });
      }, { accountId: x.actors[actor].userId, doctorId: x.f.ids.doctor, selectedPatientIds: x.selectedPatientIds });
      return page;
    }
    const first = await preparedPage("secretary"), second = await preparedPage("secretary2");
    const doctor = await preparedPage("doctor"), staff = await preparedPage("staff");
    await x.activate();
    await Promise.all([first.reload(), second.reload(), doctor.reload(), staff.reload()]);
    for (const page of [first, second, doctor, staff]) {
      await expect(page.getByRole("region", { name: "Shared local queue" })).toBeVisible({ timeout: 20000 });
      await expect(page.getByText("Local clinic", { exact: true })).toBeVisible();
    }
    await first.getByRole("textbox", { name: "Reason for visit", exact: true }).fill("Unsent synthetic clinic draft");
    let loseReply = true;
    await first.route("**/api/lan/v1/queue/command", async route => {
      if (!loseReply) return route.continue();
      loseReply = false;
      await route.fetch(); // The real transaction commits; only its reply is lost.
      await route.abort("failed");
    });
    await first.getByRole("button", { name: /Mark arrived:/ }).first().click();
    await expect(first.getByText("Saved on the clinic server.", { exact: true })).toBeVisible({ timeout: 20000 });
    await expect.poll(() => x.local.prisma.localOperation.count()).toBe(1);
    await expect(second.getByLabel("Queue number 2", { exact: true })).toBeVisible({ timeout: 20000 });
    expect(await x.local.prisma.localQueueCommand.count()).toBe(1);
    const firstCall = first.getByRole("button", { name: /^Call patient:/ }).first();
    await firstCall.click();
    await expect.poll(() => x.local.prisma.localOperation.count()).toBe(2);
    await expect(second.getByRole("button", { name: /^Serve now:/ })).toBeVisible({ timeout: 20000 });
    await expect.poll(() => socketEvents.length).toBeGreaterThanOrEqual(2);
    expect(socketEvents.join(" ")).not.toMatch(/firstName|patientId|diagnosis|Synthetic Queue/);
    let interrupt = true;
    await first.route("**/api/lan/v1/preparation/authority", route => interrupt ? route.abort("failed") : route.continue());
    await expect(first.getByText("Paused", { exact: true })).toBeVisible({ timeout: 15000 });
    interrupt = false;
    await expect(first.getByRole("region", { name: "Shared local queue" })).toBeVisible({ timeout: 15000 });
    await expect(first.getByRole("textbox", { name: "Reason for visit", exact: true })).toHaveValue("Unsent synthetic clinic draft", { timeout: 15000 });
    const stored = await first.evaluate(async () => {
      const db = await new Promise(resolve => { const request = globalThis.indexedDB.open("eopd-lan-device-v1", 1); request.onsuccess = () => resolve(request.result); });
      const value = await new Promise(resolve => { const tx = db.transaction("identity"); const request = tx.objectStore("identity").get("device"); tx.oncomplete = () => resolve(request.result); });
      db.close();
      return { fields: Object.keys(value).sort(), session: Object.keys(value.session).sort(), localStorage: { ...localStorage }, caches: await globalThis.caches.keys() };
    });
    expect(stored).toEqual({ fields: ["deviceId", "keys", "session"], session: ["csrf", "reviewScope", "sessionId", "userId"], localStorage: {}, caches: [] });
    await second.routeWebSocket("**/api/lan/v1/socket.io/**", socket => socket.close());
    await second.reload();
    await expect(second.getByRole("button", { name: /^Serve now:/ })).toBeVisible({ timeout: 15000 });
    await first.getByRole("button", { name: "Request priority", exact: true }).first().click();
    await expect(second.getByText(/Senior citizen · PENDING/i)).toBeVisible({ timeout: 15000 });
    await expect.poll(() => x.local.prisma.localOperation.count()).toBe(3);
    const unpreparedContext = await browser.newContext(); contexts.push(unpreparedContext);
    const unprepared = await unpreparedContext.newPage(); await unprepared.goto(origin);
    await expect(unprepared.getByText(/This device has no confirmed clinic access/)).toBeVisible();
    await expect(unprepared.getByRole("region", { name: "Shared local queue" })).toHaveCount(0);
    const denied = await unprepared.request.post(`${origin}/api/lan/v1/queue/snapshot`, { headers: { Origin: "https://another-clinic.test" }, data: {} });
    expect(denied.status()).toBe(403);
    await unprepared.goto(otherOrigin);
    expect(await unprepared.evaluate(() => globalThis.indexedDB.databases())).toEqual([]);
    expect(await unprepared.evaluate(async target => {
      try { await fetch(`${target}/api/lan/v1/queue/snapshot`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" }); return "unexpected-access"; }
      catch { return "blocked"; }
    }, origin)).toBe("blocked");
    expect(external).toEqual([]); expect(errors).toEqual([]); expect(throttled).toEqual([]);
    await mkdir("output/lan-phase5", { recursive: true });
    await first.screenshot({ path: "output/lan-phase5/shared-queue.png", fullPage: true });
    await first.setViewportSize({ width: 320, height: 800 });
    expect(await first.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true);
    await first.getByRole("button", { name: "Lock this device", exact: true }).focus();
    await first.keyboard.press("Tab");
    await expect(first.getByRole("button", { name: "Pause queue", exact: true })).toBeFocused();
    await first.screenshot({ path: "output/lan-phase5/shared-queue-mobile.png", fullPage: true });
    await second.getByRole("button", { name: /^Serve now:/ }).click();
    await expect(first.getByRole("button", { name: "Complete visit", exact: true })).toBeDisabled();
    await doctor.getByRole("button", { name: "Record diagnosis", exact: true }).click();
    await doctor.getByRole("textbox", { name: "Diagnosis", exact: true }).fill("Synthetic browser diagnosis");
    let loseDiagnosis = true;
    await doctor.route("**/api/lan/v1/queue/command", async route => {
      if (!loseDiagnosis) return route.continue();
      loseDiagnosis = false; await route.fetch(); await route.abort("failed");
    });
    await doctor.getByRole("button", { name: "Save diagnosis", exact: true }).click();
    await expect(first.getByText("Diagnosis: Synthetic browser diagnosis", { exact: true })).toBeVisible({ timeout: 20000 });
    await expect.poll(() => x.local.prisma.localDiagnosisRevision.count()).toBe(1);
    await expect(first.getByRole("button", { name: "Complete visit", exact: true })).toBeEnabled();
    await second.getByRole("button", { name: "Complete visit", exact: true }).click();
    await expect(doctor.getByText("Completed locally, awaiting cloud application.", { exact: true })).toBeVisible({ timeout: 20000 });
    expect(await x.local.prisma.localVisitCompletion.count()).toBe(1);
    expect(await staff.getByText("Diagnosis: Synthetic browser diagnosis", { exact: true }).count()).toBe(0);
    const billing = second.getByRole("region", { name: "Local consultation billing", exact: true });
    await billing.getByRole("button", { name: "Review and post bill", exact: true }).click();
    const billDialog = second.getByRole("dialog", { name: "Review consultation bill", exact: true });
    await billDialog.getByRole("button", { name: "Add service", exact: true }).click();
    await billDialog.getByRole("textbox", { name: "Service name 1", exact: true }).fill("Synthetic service");
    await billDialog.getByRole("spinbutton", { name: "Service amount 1", exact: true }).fill("0.30");
    await billDialog.getByLabel("Discount", { exact: true }).fill("0.05");
    await expect(billDialog.getByText(/Amount due ₱ 100.25/)).toBeVisible();
    await billDialog.getByRole("button", { name: "Post bill", exact: true }).click();
    await expect(billDialog).toHaveCount(0, { timeout: 20000 });
    await billing.getByRole("button", { name: "Record cash received", exact: true }).click();
    const cashDialog = second.getByRole("dialog", { name: "Record cash received", exact: true });
    await cashDialog.getByLabel("Paper receipt series or book", { exact: true }).fill("SYNTHETIC-BROWSER");
    await cashDialog.getByLabel("Paper receipt number", { exact: true }).fill("0000456");
    await cashDialog.getByRole("checkbox").check();
    let loseCash = true;
    await second.route("**/api/lan/v1/queue/command", async route => {
      if (!loseCash || route.request().postDataJSON().data?.action !== "RECORD_CASH") return route.continue();
      loseCash = false; await route.fetch(); await route.abort("failed");
    });
    await cashDialog.getByRole("button", { name: "Confirm cash received", exact: true }).click();
    await expect(cashDialog).toHaveCount(0, { timeout: 20000 });
    await expect(first.getByText(/Paper receipt: SYNTHETIC-BROWSER \/ 0000456/)).toBeVisible({ timeout: 20000 });
    expect(await x.local.prisma.localCashCapture.count()).toBe(1);
    expect((await x.local.prisma.localCashCapture.findFirstOrThrow()).amountCents).toBe(10025n);
    await expect(billing.getByRole("button", { name: "Edit bill", exact: true })).toHaveCount(0, { timeout: 20000 });
    await mkdir("output/lan-phase7", { recursive: true });
    await second.screenshot({ path: "output/lan-phase7/recorded-cash.png", fullPage: true });
    const registration = staff.getByRole("region", { name: "Registration drafts", exact: true });
    const fields = { "First name": "Synthetic", "Last name": "DraftBrowser", "Contact number": "09179999999",
      "Date of birth": "1990-01-01", Address: "Synthetic browser address" };
    for (const [name, value] of Object.entries(fields)) await registration.getByLabel(name, { exact: true }).fill(value);
    expect(await x.local.prisma.localRegistrationDraft.count()).toBe(0);
    await registration.getByRole("button", { name: "Save registration draft", exact: true }).click();
    await expect(registration.getByText(/Draft registration saved on the clinic server · Revision 1/)).toBeVisible({ timeout: 20000 });
    await staff.reload();
    await staff.getByRole("button", { name: "Open draft: Synthetic DraftBrowser", exact: true }).click();
    await expect(registration.getByLabel("Address", { exact: true })).toHaveValue(fields.Address);
    await registration.getByLabel("Address", { exact: true }).fill("Corrected synthetic browser address");
    await registration.getByRole("button", { name: "Save registration draft", exact: true }).click();
    await expect(registration.getByText(/Draft registration saved on the clinic server · Revision 2/)).toBeVisible({ timeout: 20000 });
    expect(await x.local.prisma.localRegistrationDraftRevision.count()).toBe(2);
    expect(await first.getByRole("region", { name: "Registration drafts", exact: true }).count()).toBe(0);
    expect(await x.local.prisma.localOperation.count()).toBe(10);
    rejectDraftStorage = true;
    await registration.getByLabel("Address", { exact: true }).fill("Unconfirmed synthetic draft correction");
    await registration.getByRole("button", { name: "Save registration draft", exact: true }).click();
    await expect(staff.getByText(/Outcome unknown/)).toBeVisible({ timeout: 20000 });
    await expect(registration.getByLabel("Address", { exact: true })).toHaveValue("Unconfirmed synthetic draft correction", { timeout: 15000 });
    await expect(registration.getByRole("button", { name: "Save registration draft", exact: true })).toBeDisabled();
    expect(await x.local.prisma.localRegistrationDraftRevision.count()).toBe(2);
    expect(await x.local.prisma.localOperation.count()).toBe(10);
    await mkdir("output/lan-phase6", { recursive: true });
    await staff.screenshot({ path: "output/lan-phase6/registration-drafts.png", fullPage: true });
    await doctor.screenshot({ path: "output/lan-phase6/completed-diagnosis.png", fullPage: true });
    expect(external).toEqual([]); expect(errors).toEqual([]); expect(throttled).toEqual([]);
    expect(socketEvents.join(" ")).not.toMatch(/DraftBrowser|Synthetic browser diagnosis|encryptedPatient/);
    await staff.getByRole("button", { name: "Lock this device", exact: true }).click();
    await expect(staff.getByRole("region", { name: "Registration drafts", exact: true })).toHaveCount(0);
    await x.lifecycle.seal(x.expected);
    await expect(first.getByText("Syncing", { exact: true })).toBeVisible({ timeout: 15000 });
    expect(await x.local.prisma.localOperation.count()).toBe(10);
    x.cloudOnline(true); await x.tick();
    await transport.service.submit(transport.request(await transport.rows()));
    const apply = createCloudApplication({ database: x.cloud.prisma, storage });
    // The real sender's status polls retrigger application. A draft following
    // cash can finish only after that preceding financial outcome is terminal.
    await expect.poll(async () => {
      await apply(x.expected);
      const works = await x.cloud.prisma.lanApplicationWork.findMany({ include: { receipt: true } });
      return works.map(w => [w.receipt.sequence.toString(), w.receipt.kind, w.state, w.lastErrorCode]).filter(w => !["APPLIED", "RESOLVED"].includes(w[2]));
    }, { timeout: 15000 }).toEqual([]);
    await handover.advance(x.expected);
    await expect(first.getByText("Clinic handover confirmed. Online work can resume.", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(first.getByRole("region", { name: "Shared local queue", exact: true })).toHaveCount(0);
    let healthProbes = 0;
    await first.route("**/api/lan/v1/cloud-health", route => { healthProbes++; return route.continue(); });
    await expect.poll(() => healthProbes, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
    expect(await x.local.prisma.localOperation.count()).toBe(10);
    expect((await x.local.prisma.localScope.findUniqueOrThrow({ where: { id_epoch: { id: x.expected.scopeId, epoch: 1n } } })).state).toBe("SEALED");
    expect(errors).toEqual([]); expect(throttled).toEqual([]);
  } finally {
    for (const context of contexts) await context.close();
    closeRealtime?.();
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => cloudPage.close(resolve));
    await x?.close();
  }
});

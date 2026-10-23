import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createQueueFixture } from "../../server/tests/integration/support/lan-queue-fixture.js";
import { createLanApp } from "../../server/src/lan/app.js";
import { createQueueRouter } from "../../server/src/lan/queue/routes.js";
import { createPreparationRouter } from "../../server/src/lan/preparation/routes.js";
import { createLocalHandover } from "../../server/src/lan/authority/handover.js";

test("a reopened expired device can find sealed online review without regaining local clinical access", async ({ browser }) => {
  test.setTimeout(120000);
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
  let x, context, cloudOnline = false, expired = false;
  const clinicalRequestsAfterExpiry = [], metadata = [], errors = [];
  try {
    x = await createQueueFixture({ origin, autoTakeover: false });
    const handover = createLocalHandover({ ...x.queueOptions, exchange: async () => { throw new Error("No handover offer in this scenario."); } });
    handler = createLanApp({ origin, staticRoot: fileURLToPath(new URL("../../client/dist", import.meta.url)),
      database: { probe: async () => {}, prisma: x.local.prisma }, access: x.access,
      preparation: createPreparationRouter({ access: x.access, store: x.store, lifecycle: x.lifecycle, handover, origin }),
      queue: createQueueRouter({ queue: x.queue, origin }) });
    context = await browser.newContext();
    context.on("page", current => current.on("pageerror", error => errors.push(error.message)));
    await context.route("**/*", route => {
      if (new URL(route.request().url()).pathname === "/api/lan/v1/cloud-health") return route.fulfill({ json: { online: cloudOnline } });
      return route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort();
    });
    context.on("request", request => {
      if (expired && /\/api\/lan\/v1\/queue\/(?:snapshot|command)$/.test(new URL(request.url()).pathname)) clinicalRequestsAfterExpiry.push(request.url());
    });
    let page = await context.newPage();
    await page.exposeFunction("syntheticPrepare", input => x.onlinePrepare("secretary", input));
    await page.goto(origin);
    await page.evaluate(async input => {
      const device = await import("/client/src/lan/device.js");
      await device.prepareDevice({ ...input, onlinePrepare: globalThis.syntheticPrepare });
    }, { accountId: x.actors.secretary.userId, doctorId: x.f.ids.doctor, selectedPatientIds: x.selectedPatientIds });
    await x.activate(); await page.reload();
    await expect(page.getByRole("region", { name: "Shared local queue" })).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: /Mark arrived:/ }).first().click();
    await expect.poll(() => x.local.prisma.localOperation.count()).toBe(1);
    const reviewScope = await page.evaluate(async () => {
      const db = await new Promise(resolve => { const req = globalThis.indexedDB.open("eopd-lan-device-v1", 1); req.onsuccess = () => resolve(req.result); });
      const row = await new Promise(resolve => { const tx = db.transaction("identity"), req = tx.objectStore("identity").get("device"); tx.oncomplete = () => resolve(req.result); });
      db.close(); return row.session.reviewScope;
    });
    expect(reviewScope).toEqual(x.expected);
    await x.lifecycle.seal(x.expected);
    expect(await x.local.prisma.localHandover.count()).toBe(0);
    await page.close();
    x.time(x.at + 13 * 3600000); expired = true; cloudOnline = true;
    page = await context.newPage();
    page.on("response", response => {
      if (new URL(response.url()).pathname.endsWith("/handover-status") && response.ok()) void response.json().then(body => metadata.push(body));
    });
    await page.goto(origin);
    await expect(page.getByRole("region", { name: "Review retained clinic changes" })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Current online personnel sign-in and verification are required to review saved work.", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Shared local queue" })).toHaveCount(0);
    await expect(page.getByText("Synthetic Queue0", { exact: true })).toHaveCount(0);
    await expect.poll(() => metadata.length).toBeGreaterThan(0);
    expect(Object.keys(metadata[0]).sort()).toEqual(["epoch", "handoverComplete", "pendingOutcome", "scopeId", "state"]);
    expect(metadata[0]).toMatchObject({ ...x.expected, state: "SEALED", handoverComplete: false, pendingOutcome: null });
    const deviceState = await page.evaluate(async () => {
      const device = await import("/client/src/lan/device.js");
      const review = await device.resumePreparedReview();
      await device.bindPreparedAccount(review.accountId);
      let localReadDenied = false;
      try { await device.preparedRequest("/api/lan/v1/queue/snapshot", null, { accountId: review.accountId }); } catch { localReadDenied = true; }
      return { review, localReadDenied, storage: Object.values(globalThis.localStorage).join(" "), caches: await globalThis.caches.keys() };
    });
    expect(deviceState).toEqual({ review: { ...x.expected, accountId: x.actors.secretary.userId, recoveryOnly: true }, localReadDenied: true, storage: "", caches: [] });
    expect(clinicalRequestsAfterExpiry).toEqual([]);
    expect(await x.local.prisma.localOperation.count()).toBe(1);
    // Wait for the embedded sign-in page and its fixed navigation, so this
    // also proves that the online page cannot cover the clinic lock control.
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await page.getByRole("button", { name: "Lock this device", exact: true }).click();
    await expect(page.getByRole("region", { name: "Review retained clinic changes" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => (await import("/client/src/lan/device.js")).resumePreparedReview())).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await context?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await x?.close();
  }
});

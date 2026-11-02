// Exercise the generated worker and application with two real worker revisions.
// The built files remain unchanged; only this local server's sw.js response varies.
import assert from "node:assert/strict";
import console from "node:console";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
const workerSource = await readFile(path.join(dist, "sw.js"), "utf8");
const index = await readFile(path.join(dist, "index.html"));
const health = { status: "ok", service: "e-OPD API" };
const contentTypes = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon",
};
let revision = 1;
const servedRevisions = [];
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://fixture.test").pathname);
    response.setHeader("Cache-Control", "no-cache, max-age=0, must-revalidate");
    if (pathname === "/api/health") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(health));
      return;
    }
    if (pathname === "/sw.js") {
      servedRevisions.push(revision);
      response.setHeader("Content-Type", "text/javascript");
      response.end(`${workerSource}\n// Isolated browser lifecycle revision ${revision}.\n` +
        `self.addEventListener('message', event => {\n` +
        `  if (event.data?.type === 'EOPD_TEST_REVISION') event.ports[0]?.postMessage(${revision});\n` +
        `});\n`);
      return;
    }
    const file = path.resolve(dist, `.${pathname}`);
    if (!file.startsWith(`${path.resolve(dist)}${path.sep}`) && file !== path.resolve(dist)) {
      response.writeHead(403).end();
      return;
    }
    if (await stat(file).then((entry) => entry.isFile(), () => false)) {
      response.setHeader("Content-Type", contentTypes[path.extname(file)] ?? "application/octet-stream");
      response.end(await readFile(file));
    } else if (request.headers.accept?.includes("text/html")) {
      response.setHeader("Content-Type", "text/html");
      response.end(index);
    } else {
      response.writeHead(404).end();
    }
  } catch {
    response.writeHead(500).end("Local PWA fixture failed");
  }
});

let browser;
try {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const context = await browser.newContext({ serviceWorkers: "allow" });
  const unexpectedRequests = [];
  const pageErrors = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    // The API base URL is supplied by the build. Never call its live endpoint.
    if (url.pathname === "/api/health") return route.fulfill({ json: health });
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://fonts.googleapis.com") return route.fulfill({ contentType: "text/css", body: "" });
    unexpectedRequests.push(`${url.origin}${url.pathname}`);
    return route.abort("blockedbyclient");
  });

  async function open(routePath, heading) {
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto(`${origin}${routePath}`);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await page.evaluate(() => globalThis.navigator.serviceWorker.ready);
    await page.waitForFunction(() => Boolean(globalThis.navigator.serviceWorker.controller));
    return page;
  }
  async function controllerRevision(page) {
    return page.evaluate(() => new Promise((resolve, reject) => {
      const channel = new globalThis.MessageChannel();
      const timer = globalThis.setTimeout(() => reject(new Error("Worker did not report its revision")), 5000);
      channel.port1.onmessage = (event) => { globalThis.clearTimeout(timer); resolve(event.data); };
      globalThis.navigator.serviceWorker.controller.postMessage({ type: "EOPD_TEST_REVISION" }, [channel.port2]);
    }));
  }
  async function sentinel(page) {
    return page.evaluate(() => globalThis.pwaLifecycleSentinel);
  }
  const updateButton = (page) => page.getByRole("button", { name: "Update now", exact: true });
  const updateReady = (page) => page.getByText("Update ready", { exact: true });

  const first = await open("/faq", "Frequently asked questions");
  const second = await open("/faq", "Frequently asked questions");
  const monitor = await open("/secretary/queue-display", "Clinic queue");
  const login = await open("/login", "Sign in to e-OPD");
  await expect(monitor.getByRole("heading", { name: "Display unavailable", exact: true })).toBeVisible();
  for (const [page, value] of [[first, "first"], [second, "second"], [monitor, "monitor"], [login, "login"]]) {
    assert.equal(await controllerRevision(page), 1);
    await page.evaluate((marker) => { globalThis.pwaLifecycleSentinel = marker; }, value);
    await expect(updateReady(page)).toHaveCount(0);
  }
  await login.getByLabel("Email address", { exact: true }).fill("unfinished@example.test");
  await login.getByLabel("Password", { exact: true }).fill("Unsubmitted fictional password");

  const navigations = new Map([[first, 0], [second, 0], [monitor, 0], [login, 0]]);
  for (const page of navigations.keys()) {
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigations.set(page, navigations.get(page) + 1);
    });
  }

  revision = 2;
  await first.evaluate(async () => (await globalThis.navigator.serviceWorker.ready).update());
  await expect(updateReady(first)).toBeVisible({ timeout: 15000 });
  await expect(updateReady(second)).toBeVisible();
  await expect(updateReady(login)).toBeVisible();
  await expect(updateReady(monitor)).toHaveCount(0);

  // The actual LoginPage form must block before sending SKIP_WAITING.
  await updateButton(login).click();
  await expect(login.getByRole("alert")).toHaveText(/Finish or close the open form before updating/);
  assert.equal(await login.evaluate(async () => (await globalThis.navigator.serviceWorker.ready).waiting?.state), "installed");
  assert.equal(await controllerRevision(login), 1);
  assert.equal(await sentinel(login), "login");
  await expect(login.getByLabel("Email address", { exact: true })).toHaveValue("unfinished@example.test");
  await expect(login.getByLabel("Password", { exact: true })).toHaveValue("Unsubmitted fictional password");
  assert.ok([...navigations.values()].every((count) => count === 0));

  await Promise.all([
    first.waitForEvent("framenavigated", (frame) => frame === first.mainFrame()),
    updateButton(first).click(),
  ]);
  await expect(first.getByRole("heading", { name: "Frequently asked questions", exact: true })).toBeVisible();
  await first.waitForFunction(() => Boolean(globalThis.navigator.serviceWorker.controller));
  assert.equal(await controllerRevision(first), 2);
  assert.equal(await sentinel(first), undefined);
  assert.equal(navigations.get(first), 1);

  // Activation reaches the other controllers, without reloading their JS state.
  for (const [page, value] of [[second, "second"], [monitor, "monitor"], [login, "login"]]) {
    await expect.poll(() => controllerRevision(page)).toBe(2);
    assert.equal(await sentinel(page), value);
    assert.equal(navigations.get(page), 0);
  }
  await expect(updateReady(second)).toBeVisible();
  await expect(updateReady(monitor)).toHaveCount(0);
  await expect(login.getByLabel("Email address", { exact: true })).toHaveValue("unfinished@example.test");
  await expect(login.getByLabel("Password", { exact: true })).toHaveValue("Unsubmitted fictional password");

  // A second tab can opt in after the worker has already been activated.
  await Promise.all([
    second.waitForEvent("framenavigated", (frame) => frame === second.mainFrame()),
    updateButton(second).click(),
  ]);
  await expect(second.getByRole("heading", { name: "Frequently asked questions", exact: true })).toBeVisible();
  assert.equal(await sentinel(second), undefined);
  assert.equal(navigations.get(second), 1);
  assert.equal(await sentinel(monitor), "monitor");
  assert.equal(await sentinel(login), "login");
  assert.equal(navigations.get(monitor), 0);
  assert.equal(navigations.get(login), 0);
  assert.ok(servedRevisions.includes(1) && servedRevisions.includes(2));
  assert.deepEqual(unexpectedRequests, [], "The browser must not contact a live service");
  assert.deepEqual(pageErrors, []);
  console.log("PWA update lifecycle passed: real generated worker revisions, form blocked before activation, only user-selected tabs reload, queue monitor and unfinished login state survive.");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

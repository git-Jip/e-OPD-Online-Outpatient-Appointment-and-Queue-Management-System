import { expect, test } from "@playwright/test";

const health = { status: "ok", service: "e-OPD API" };
async function mockHealth(page, handler = (route) => route.fulfill({ json: health })) {
  await page.route("**/api/health", handler);
}

test("an open app requires a connection and recovers without offline preparation", async ({ page, context }) => {
  const oldRequests = [];
  page.on("request", (request) => {
    if (/\/api\/(?:offline|lan|lan-sync|clinic-outage)(?:\/|$)/.test(request.url())) oldRequests.push(request.url());
  });
  await mockHealth(page);
  await page.goto("/faq");
  await expect(page.getByRole("heading", { name: /frequently asked questions/i })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole("heading", { name: "Connection unavailable" })).toBeVisible();
  await expect(page.getByText("If you submitted an action", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: /frequently asked questions/i })).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: /frequently asked questions/i })).toBeVisible();
  expect(oldRequests).toEqual([]);
});

test("a live network with an unavailable or wrong API never opens clinic pages", async ({ page }) => {
  await mockHealth(page, (route) => route.fulfill({ status: 503, json: { status: "unavailable" } }));
  await page.goto("/secretary/payments");
  await expect(page.getByRole("heading", { name: "Connection unavailable" })).toBeVisible();
  await page.unroute("**/api/health");
  await mockHealth(page, (route) => route.fulfill({ json: { status: "ok", service: "another app" } }));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("The connection is still unavailable.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connection unavailable" })).toBeVisible();
});

test("connection loss blocks interaction and preserves an open form without replay", async ({ page, context }) => {
  let submissions = 0;
  await mockHealth(page);
  await page.route("**/api/auth/password-login", (route) => {
    submissions += 1;
    return route.fulfill({ status: 401, json: { message: "Invalid login credentials." } });
  });
  await page.goto("/login");
  const email = page.getByLabel("Email address", { exact: true });
  await email.fill("patient@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password-only");
  await context.setOffline(true);
  await expect(page.getByRole("dialog", { name: "Connection unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  await expect(page.getByText("Your open form stays in this tab.", { exact: false })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeFocused();
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: "Sign in to e-OPD" })).toBeVisible();
  await expect(email).toHaveValue("patient@example.test");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("test-password-only");
  expect(submissions).toBe(0);
});

test("the production manifest and branded icons are installable assets", async ({ page, request }) => {
  await mockHealth(page);
  await page.goto("/faq");
  const manifestPath = await page.locator('link[rel="manifest"]').getAttribute("href");
  const response = await request.get(manifestPath);
  expect(response.ok()).toBeTruthy();
  const manifest = await response.json();
  expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone", short_name: "e-OPD" });
  for (const icon of manifest.icons) {
    const iconResponse = await request.get(icon.src);
    expect(iconResponse.ok()).toBeTruthy();
    expect(iconResponse.headers()["content-type"]).toContain("image/png");
    const bytes = await iconResponse.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icon.sizes);
  }
});

test("a cached PWA reopens offline without exposing or deleting retained vaults", async ({ page, context }) => {
  await mockHealth(page);
  await page.goto("/faq");
  await expect(page.getByRole("heading", { name: /frequently asked questions/i })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open("eopd-offline-v1", 2);
      request.onupgradeneeded = () => request.result.createObjectStore("records", { keyPath: "key" });
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("records", "readwrite");
        transaction.objectStore("records").put({ key: "retained", sealed: "sealed-unsynced-evidence" });
        transaction.oncomplete = () => { database.close(); resolve(); };
        transaction.onerror = () => reject(transaction.error);
      };
      request.onerror = () => reject(request.error);
    });
  });
  // The shell's service worker takes control on the next navigation.
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const cachedPaths = await page.evaluate(async () => {
    const keys = await globalThis.caches.keys();
    const requests = await Promise.all(keys.map(async (key) => (await globalThis.caches.open(key)).keys()));
    return requests.flat().map((request) => request.url);
  });
  expect(cachedPaths.length).toBeGreaterThan(0);
  expect(cachedPaths.some((url) => /\/api(?:\/|$)|supabase\.co|\/socket\.io|\/payment-return/.test(url))).toBe(false);
  await page.unroute("**/api/health");
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Connection unavailable" })).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: /unlock|prepare|sync/i })).toHaveCount(0);
  const retained = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open("eopd-offline-v1", 2);
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction("records").objectStore("records").get("retained");
      read.onsuccess = () => { database.close(); resolve(read.result?.sealed); };
      read.onerror = () => reject(read.error);
    };
    request.onerror = () => reject(request.error);
  }));
  expect(retained).toBe("sealed-unsynced-evidence");
});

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

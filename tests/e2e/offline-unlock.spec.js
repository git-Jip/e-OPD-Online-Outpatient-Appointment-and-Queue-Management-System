import assert from "node:assert/strict";
import { test, expect, chromium } from "@playwright/test";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

test("the installed shell cold-reopens and unlocks with the same persisted device while all network is unavailable", async () => {
  const directory = await mkdtemp(join(tmpdir(), "eopd-offline-browser-"));
  const marker = randomUUID();
  await writeFile(join(directory, "eopd-test-marker"), marker);
  let context;
  try {
    context = await chromium.launchPersistentContext(directory, { channel: "chrome", headless: true, serviceWorkers: "allow" });
    await context.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
    let page = await context.newPage();
    await page.goto("http://127.0.0.1:4178/offline");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await loadVaultFixture(page);
    const fixture = syntheticOfflineFixture("DOCTOR");
    await installSyntheticVault(page, fixture);
    await context.close(); context = null;

    context = await chromium.launchPersistentContext(directory, { channel: "chrome", headless: true, serviceWorkers: "allow" });
    await context.setOffline(true);
    const requests = [];
    context.on("request", (request) => { if (/clerk|accounts\./i.test(request.url())) requests.push(request.url()); });
    page = await context.newPage();
    await page.goto("http://127.0.0.1:4178/offline");
    await expect(page.getByRole("heading", { name: "Unlock offline workspace" })).toBeVisible();
    await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toHaveCount(0);
    await page.getByLabel("Offline passphrase", { exact: true }).fill("incorrect separate offline phrase");
    await page.getByRole("button", { name: "Unlock workspace" }).click();
    await expect(page.getByRole("alert")).toContainText("Unable to unlock");
    await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
    await page.getByRole("button", { name: "Unlock workspace" }).click();
    await expect(page.getByRole("heading", { name: "Prepared clinic workspace" })).toBeVisible();
    await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toBeVisible();
    await expect(page.getByText("Current saved diagnosis: Synthetic sealed diagnosis")).toBeVisible();
    expect(requests).toEqual([]);
    await page.getByRole("button", { name: "Lock workspace" }).click();
    await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Offline passphrase", { exact: true })).toHaveValue("");
  } finally {
    await context?.close();
    assert.ok(resolve(directory).startsWith(`${resolve(tmpdir())}${sep}`) && basename(directory).startsWith("eopd-offline-browser-"));
    assert.equal(await readFile(join(directory, "eopd-test-marker"), "utf8"), marker);
    await rm(directory, { recursive: true, force: true });
  }
});

test("an open-dashboard vault automatically reopens after an offline reload without a password", async ({ page, context }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline");
  await loadVaultFixture(page);
  const fixture = { ...syntheticOfflineFixture("DOCTOR"), accessStyle: "open-session" };
  const partition = await installSyntheticVault(page, fixture);
  const stored = await page.evaluate(async (key) => ({
    header: await globalThis.OfflineFixture.vault.getOfflineVault(key),
    nonExtractable: (await globalThis.OfflineFixture.database.vaultGet("deviceKeys", key)).autoKey.extractable === false,
  }), partition);
  expect(stored.header.autoWrapper.ciphertext).toBeTruthy();
  expect(stored.nonExtractable).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Prepared clinic workspace" })).toBeVisible();
  await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Offline passphrase", { exact: true })).toHaveCount(0);
});

test("reopening the app from a role dashboard reaches the prepared work during an outage", async () => {
  const directory = await mkdtemp(join(tmpdir(), "eopd-offline-reopen-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(directory, { channel: "chrome", headless: true, serviceWorkers: "allow" });
    let page = await context.newPage();
    await page.goto("http://127.0.0.1:4178/offline");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await loadVaultFixture(page);
    await installSyntheticVault(page, { ...syntheticOfflineFixture("DOCTOR_SECRETARY"), accessStyle: "open-session" });
    await context.close(); context = null;

    context = await chromium.launchPersistentContext(directory, { channel: "chrome", headless: true, serviceWorkers: "allow" });
    await context.setOffline(true);
    page = await context.newPage();
    await page.goto("http://127.0.0.1:4178/secretary/dashboard");
    await expect(page).toHaveURL(/\/secretary\/dashboard$/);
    await expect(page.getByRole("heading", { name: "This page needs the clinic connection" })).toBeVisible();
    await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Queue" }).click();
    await expect(page.getByRole("heading", { name: "Secretary local queue" })).toBeVisible();
    await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Walk-ins" }).click();
    await expect(page.getByRole("heading", { name: "Existing patient walk-in", level: 1 })).toBeVisible();
    await expect(page.getByRole("option", { name: /Synthetic Sealed Patient/ })).toHaveCount(1);
    await expect(page.getByLabel("Offline passphrase", { exact: true })).toHaveCount(0);
    await page.getByLabel("Patient", { exact: true }).selectOption({ index: 1 });
    await page.getByRole("button", { name: "Save temporary queue turn" }).click();
    await expect(page.getByRole("status")).toContainText("Local turn saved securely");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Existing patient walk-in", level: 1 })).toBeVisible();
    await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Queue" }).click();
    await expect(page.getByRole("list", { name: "Secretary local queue" }).getByText("Synthetic Sealed Patient")).toBeVisible();
  } finally {
    await context?.close();
    assert.ok(resolve(directory).startsWith(`${resolve(tmpdir())}${sep}`) && basename(directory).startsWith("eopd-offline-reopen-"));
    await rm(directory, { recursive: true, force: true });
  }
});

for (const role of [
  { code: "OPD_STAFF", path: "/staff/walk-ins", heading: "Patient registration drafts" },
  { code: "DOCTOR", path: "/doctor/appointments", heading: "Doctor diagnosis drafts" },
]) {
  test(`${role.code} reloads into its designated offline module without a password`, async ({ page, context }) => {
    await page.goto("/offline");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await loadVaultFixture(page);
    await installSyntheticVault(page, { ...syntheticOfflineFixture(role.code), accessStyle: "open-session" });
    await context.setOffline(true);
    await page.goto(role.path);
    await expect(page.getByRole("heading", { name: role.heading })).toBeVisible();
    await expect(page.getByLabel("Offline passphrase", { exact: true })).toHaveCount(0);
  });
}

test("expired grants lock ordinary access and leave original ciphertext unchanged", async ({ page }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline"); await loadVaultFixture(page);
  const fixture = syntheticOfflineFixture("DOCTOR", { expired: true });
  const partition = await installSyntheticVault(page, fixture);
  const before = await page.evaluate((key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition);
  await page.reload();
  await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toHaveCount(0);
  await loadVaultFixture(page);
  expect(await page.evaluate((key) => globalThis.OfflineFixture.database.vaultRows("records", key), partition)).toEqual(before);
});

test("a cross-tab lock immediately hides decrypted clinic data", async ({ page, context }) => {
  await page.route((url) => url.origin !== "http://127.0.0.1:4178", (route) => route.abort());
  await page.goto("/offline"); await loadVaultFixture(page);
  const fixture = syntheticOfflineFixture("DOCTOR");
  await installSyntheticVault(page, fixture);
  await page.reload();
  await page.getByLabel("Offline passphrase", { exact: true }).fill(fixture.phrase);
  await page.getByRole("button", { name: "Unlock workspace" }).click();
  await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toBeVisible();
  const other = await context.newPage();
  await other.goto("/offline"); await loadVaultFixture(other);
  await other.evaluate(() => globalThis.OfflineFixture.locks.lockOfflineVaults());
  await expect(page.getByText("Synthetic Sealed Patient", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Unlock offline workspace" })).toBeVisible();
});

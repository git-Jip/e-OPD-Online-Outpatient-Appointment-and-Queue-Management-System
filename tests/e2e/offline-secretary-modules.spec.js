import { expect, test } from "@playwright/test";
import { build } from "../../client/node_modules/vite/dist/node/index.js";
import { fileURLToPath } from "node:url";
import { installSyntheticVault, loadVaultFixture, syntheticOfflineFixture } from "./support/offline-fixture.js";

let secretaryBundle;

async function loadSecretaryModules(page) {
  if (!secretaryBundle) secretaryBundle = build({ configFile: false, logLevel: "silent",
    esbuild: { jsx: "automatic" }, define: { "process.env.NODE_ENV": '"production"' },
    root: fileURLToPath(new URL("../../client/", import.meta.url)),
    build: { write: false, minify: false, lib: {
      entry: fileURLToPath(new URL("../../client/tests/offline-secretary-modules-entry.jsx", import.meta.url)),
      name: "OfflineSecretaryModulesFixture", formats: ["iife"],
    } } }).then((result) => (Array.isArray(result) ? result[0] : result).output.find((row) => row.type === "chunk").code);
  await page.addScriptTag({ content: await secretaryBundle });
}

async function openSecretaryModules(page, context, fixture) {
  await page.route("**/__offline_secretary_modules_fixture__", (route) => route.fulfill({
    contentType: "text/html", body: "<!doctype html><html><body></body></html>",
  }));
  await page.goto("/__offline_secretary_modules_fixture__");
  await loadVaultFixture(page);
  await loadSecretaryModules(page);
  const partition = await installSyntheticVault(page, fixture);
  await page.evaluate(async ({ key, phrase }) => {
    const session = await globalThis.OfflineFixture.vault.unlockOfflineVault(key, phrase);
    const snapshot = await session.snapshot();
    const root = globalThis.document.createElement("div");
    root.id = "secretary-modules";
    globalThis.document.body.appendChild(root);
    globalThis.OfflineSecretaryModulesFixture.mount(root, session, snapshot);
  }, { key: partition, phrase: fixture.phrase });
  await context.setOffline(true);

  const modules = page.locator("#secretary-modules");
  const navigation = modules.getByRole("navigation", { name: "Secretary module test navigation" });
  return { modules, navigation, partition };
}

test("secretary offline actions stay in Walk-ins, Queue, and Payments across route changes", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true, withRate: true });
  const { modules, navigation, partition } = await openSecretaryModules(page, context, fixture);
  await expect(modules.getByRole("heading", { name: "Existing patient walk-in" }).first()).toBeVisible();
  await modules.getByLabel("Search patients by name or contact last 4 digits").fill("1234");
  await expect(modules.getByLabel("Patient", { exact: true }).locator("option")).toHaveCount(2);
  await modules.getByLabel("Patient", { exact: true }).selectOption({ label: "Second Prepared Patient · 1985-06-01" });
  await modules.getByRole("button", { name: "Save temporary queue turn" }).click();
  await expect(modules.getByText("Local turn saved securely on this device", { exact: false })).toBeVisible();

  await navigation.getByRole("link", { name: "Queue" }).click();
  const turn = modules.getByRole("list", { name: "Secretary local queue" })
    .getByRole("listitem").filter({ hasText: "Second Prepared Patient" });
  await expect(turn).toBeVisible();
  await expect(turn.getByRole("button", { name: "Call" })).toBeEnabled({ timeout: 15000 });
  await turn.getByRole("button", { name: "Call" }).click();
  await turn.getByRole("button", { name: "Serve" }).click();
  await turn.getByRole("button", { name: "Complete local turn" }).click();
  await expect(modules.getByRole("heading", { name: "New consultation bill" })).toHaveCount(0);

  await navigation.getByRole("link", { name: "Payments" }).click();
  await expect(modules.getByRole("heading", { name: "New consultation bill" })).toBeVisible();
  await expect(modules.getByText(/provisional/i).first()).toBeVisible();
  await expect(modules.getByRole("button", { name: "Save provisional bill" })).toBeEnabled({ timeout: 15000 });
  await modules.getByRole("button", { name: "Save provisional bill" }).click();
  await modules.getByLabel("Cash collected (PHP)").fill("700.00");
  await modules.getByLabel("Paper receipt reference").fill("PAPER-MODULE-1");
  await modules.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await expect(modules.getByText(/Provisional cash pending: 1 capture/)).toBeVisible();

  const kinds = await page.evaluate(async ({ key, phrase }) => (await globalThis.OfflineFixture.vault.unlockOfflineVault(key,
    phrase)).pending().then((actions) => actions.map((action) => action.kind)), { key: partition, phrase: fixture.phrase });
  expect(kinds.sort()).toEqual(["bill.draft", "cash.capture", "queue.history", "queue.history", "queue.history", "queue.history"]);
});

test("queue writer stays held until an in-flight queue save finishes during navigation", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withOfficialEntry: true });
  const { modules, navigation } = await openSecretaryModules(page, context, fixture);
  await navigation.getByRole("link", { name: "Queue" }).click();
  const turn = modules.getByRole("list", { name: "Secretary local queue" })
    .getByRole("listitem").filter({ hasText: "Synthetic Sealed Patient" });
  await expect(turn.getByRole("button", { name: "Call" })).toBeEnabled();
  await page.evaluate(() => {
    const session = globalThis.secretaryModuleSession;
    const commit = session.commitQueueCapture.bind(session);
    globalThis.secretaryCaptureStarted = false;
    session.commitQueueCapture = async (...args) => {
      globalThis.secretaryCaptureStarted = true;
      await new Promise((resolve) => { globalThis.secretaryReleaseCapture = resolve; });
      return commit(...args);
    };
  });
  await turn.getByRole("button", { name: "Call" }).click();
  await page.waitForFunction(() => globalThis.secretaryCaptureStarted === true);
  await navigation.getByRole("link", { name: "Walk-ins" }).click();
  const patient = modules.getByLabel("Patient", { exact: true });
  const register = modules.getByRole("button", { name: "Save temporary queue turn" });
  await page.waitForTimeout(1500);
  await expect(patient).toBeDisabled();
  await expect(register).toBeDisabled();
  await page.evaluate(() => globalThis.secretaryReleaseCapture());
  await expect(patient).toBeEnabled({ timeout: 15000 });
  await patient.selectOption({ label: "Second Prepared Patient · 1985-06-01" });
  await expect(register).toBeEnabled({ timeout: 15000 });
  await navigation.getByRole("link", { name: "Queue" }).click();
  await expect(modules.getByRole("list", { name: "Secretary local queue" })
    .getByRole("listitem").filter({ hasText: "Synthetic Sealed Patient" }).getByText(/Local called/)).toBeVisible();
});

test("queue writer stays held until an in-flight cash capture finishes during navigation", async ({ page, context }) => {
  const fixture = syntheticOfflineFixture("DOCTOR_SECRETARY", { withPreparedBill: true });
  const { modules, navigation } = await openSecretaryModules(page, context, fixture);
  await navigation.getByRole("link", { name: "Payments" }).click();
  await modules.getByLabel("Cash collected (PHP)").fill("850.00");
  await modules.getByLabel("Paper receipt reference").fill("PAPER-ROUTE-RACE");
  await page.evaluate(() => {
    const session = globalThis.secretaryModuleSession;
    const save = session.saveCapture.bind(session);
    globalThis.secretaryCaptureStarted = false;
    session.saveCapture = async (...args) => {
      if (args[0]?.kind !== "cash.capture") return save(...args);
      globalThis.secretaryCaptureStarted = true;
      await new Promise((resolve) => { globalThis.secretaryReleaseCapture = resolve; });
      return save(...args);
    };
  });
  await modules.getByRole("button", { name: "Confirm onsite cash captured" }).click();
  await page.waitForFunction(() => globalThis.secretaryCaptureStarted === true);
  await navigation.getByRole("link", { name: "Walk-ins" }).click();
  const patient = modules.getByLabel("Patient", { exact: true });
  const register = modules.getByRole("button", { name: "Save temporary queue turn" });
  await page.waitForTimeout(1500);
  await expect(patient).toBeDisabled();
  await expect(register).toBeDisabled();
  await page.evaluate(() => globalThis.secretaryReleaseCapture());
  await expect(patient).toBeEnabled({ timeout: 15000 });
  await patient.selectOption({ label: "Synthetic Sealed Patient · 1990-01-01" });
  await expect(register).toBeEnabled({ timeout: 15000 });
  await navigation.getByRole("link", { name: "Payments" }).click();
  await expect(modules.getByText(/Provisional cash pending: 1 capture/)).toBeVisible();
});

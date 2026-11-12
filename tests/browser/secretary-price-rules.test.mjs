/* global window, document */
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react'; import {createRoot} from 'react-dom/client';
  import {SecretaryPriceRulesPage} from '/src/pages/doctor-secretary/SecretaryPriceRulesPage.jsx';
  import {api} from '/src/services/api.js'; import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-7xl p-4 sm:p-6"><SecretaryPriceRulesPage/></main>);
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/secretary-price-browser"),
  plugins: [{ name: "secretary-price-fixture", enforce: "pre",
    resolveId(id) { if (id === "/price-fixture.jsx") return "/__secretary-price.jsx"; },
    load(id) {
      if (id === "/__secretary-price.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (req.url !== "/secretary/price-rules") return next();
      res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/price-fixture.jsx"></script></body></html>'));
    }); },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const template = (id, code, name, category) => ({ id, code, name, category, description: "Fixture service", amount: 0, isActive: false,
    createdAt: "2026-10-29T00:00:00.000Z", updatedAt: "2026-10-29T00:00:00.000Z" });
  let removedRules = [
    template("removed-appointment", "OPD_CONSULTATION", "OPD consultation", "APPOINTMENT"),
    template("removed-prescription", "REQUEST_PRESCRIPTION_COPY", "Prescription copy", "MEDICAL_REQUEST"),
  ];
  let priceRules = [];
  let failNextSave = false;
  let discountRules = [];
  let discountReads = 0;
  let failNextDiscountWrite = false;
  const discountWrites = [];
  const writes = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith("/api/doctor/managed-discount-rules")) {
      const method = request.method();
      if (method === "GET") {
        discountReads += 1;
        return route.fulfill({ json: { discountRules } });
      }
      const id = pathname.split("/").at(-1);
      const payload = request.postDataJSON();
      discountWrites.push({ method, id, payload });
      if (failNextDiscountWrite) {
        failNextDiscountWrite = false;
        return route.fulfill({ status: 409, json: { message: "Discount change could not be saved." } });
      }
      if (method === "DELETE") {
        discountRules = discountRules.filter((rule) => rule.id !== id);
        return route.fulfill({ json: { message: "Discount removed." } });
      }
      const discountRule = { ...payload, id: method === "POST" ? `discount-${discountWrites.length}` : id, isActive: true };
      if (method === "POST") discountRules.push(discountRule);
      else discountRules = discountRules.map((rule) => rule.id === id ? discountRule : rule);
      return route.fulfill({ status: method === "POST" ? 201 : 200, json: { discountRule } });
    }
    assert.ok(pathname.startsWith("/api/doctor/managed-price-rules"), "Pricing should use its existing doctor-scoped endpoints.");
    if (request.method() === "GET") return route.fulfill({ json: { doctorId: "doctor-one", doctorName: "Dr. Example Reyes", priceRules, removedRules } });
    const payload = request.postDataJSON();
    writes.push({ method: request.method(), pathname, payload });
    if (failNextSave) {
      failNextSave = false;
      return route.fulfill({ status: 409, json: { message: "The price could not be saved. Please try again." } });
    }
    assert.ok(["POST", "PUT"].includes(request.method()), "This test must not delete a service.");
    if (payload.category === "APPOINTMENT") {
      assert.ok(["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"].includes(payload.code), "Consultation rates must retain their billing code.");
    }
    let row;
    if (request.method() === "POST") {
      assert.ok(!priceRules.some(rule => rule.code === payload.code), "Selecting an existing consultation must edit it rather than create a duplicate.");
      const removed = removedRules.find(rule => rule.code === payload.code);
      row = { ...template(removed?.id ?? `price-${writes.length}`, payload.code, payload.name, payload.category), ...payload };
      removedRules = removedRules.filter(rule => rule.code !== payload.code);
      priceRules.push(row);
    } else {
      const id = pathname.split("/").at(-1);
      const previous = priceRules.find(rule => rule.id === id);
      assert.ok(previous, "Only the selected doctor's existing price can be edited.");
      row = { ...previous, ...payload };
      priceRules = priceRules.map(rule => rule.id === id ? row : rule);
    }
    return route.fulfill({ status: request.method() === "POST" ? 201 : 200, json: { priceRule: row } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  const open = () => page.goto(`${base}/secretary/price-rules`);
  const form = page.locator("form");
  const choose = async (name, value) => {
    const select = form.locator(`select[name="${name}"]`);
    await select.locator("..").getByRole("combobox").click();
    await page.locator(`[role="option"][data-value="${value}"]`).click();
  };
  const selectTemplate = async name => {
    await page.getByRole("button", { name: `View ${name} price details`, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Set price", exact: true }).click();
  };
  const submit = () => form.getByRole("button", { name: /^(Add rate|Save changes)$/ });
  await open();
  const appointmentCard = page.getByRole("button", { name: "View By appointment consultation price details", exact: true });
  const scheduleCard = page.getByRole("button", { name: "View By schedule consultation price details", exact: true });
  await expect(appointmentCard).toBeVisible();
  await expect(scheduleCard).toBeVisible();
  await expect(page.getByRole("button", { name: "View Prescription copy price details", exact: true })).toHaveCount(0);
  await selectTemplate("By appointment consultation");
  await expect(form.locator('select[name="category"]')).toHaveValue("APPOINTMENT");
  await expect(form.locator('select[name="code"]')).toHaveValue("OPD_CONSULTATION");
  await form.getByLabel("Service name", { exact: true }).fill("Booked follow-up");
  const countBeforeInvalid = writes.length;
  await submit().click();
  assert.equal(writes.length, countBeforeInvalid, "An empty amount cannot create a price.");
  await form.getByLabel("Amount", { exact: true }).fill("-5");
  await submit().click();
  assert.equal(writes.length, countBeforeInvalid, "A negative amount cannot create a price.");
  await form.getByLabel("Amount", { exact: true }).fill("650");
  await submit().click();
  await expect(page.getByText("Price rule created.", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).payload.code, "OPD_CONSULTATION");
  assert.equal(writes.at(-1).payload.name, "Booked follow-up");
  assert.equal(writes.at(-1).payload.amount, 650);
  assert.equal(priceRules.find(rule => rule.code === "OPD_CONSULTATION").id, "removed-appointment");
  await expect(appointmentCard).toContainText("650");

  // Both supported consultation types are also available from the Add rate form.
  await choose("category", "APPOINTMENT");
  await choose("code", "OPD_SCHEDULE_CONSULTATION");
  await form.getByLabel("Service name", { exact: true }).fill("Clinic consultation");
  await form.getByLabel("Amount", { exact: true }).fill("450");
  await submit().click();
  await expect(scheduleCard).toContainText("450");
  assert.equal(writes.at(-1).payload.code, "OPD_SCHEDULE_CONSULTATION");
  assert.equal(writes.at(-1).payload.category, "APPOINTMENT");
  assert.equal(priceRules.filter(rule => rule.category === "APPOINTMENT").length, 2);

  await choose("category", "APPOINTMENT");
  await choose("code", "OPD_CONSULTATION");
  await expect(form.getByRole("heading", { name: "Edit price rule", exact: true })).toBeVisible();
  await expect(form.getByLabel("Service name", { exact: true })).toHaveValue("Booked follow-up");
  await expect(form.locator('select[name="code"]')).toBeDisabled();
  await form.getByLabel("Amount", { exact: true }).fill("700");
  failNextSave = true;
  await submit().click();
  await expect(page.getByText("The price could not be saved. Please try again.", { exact: true })).toBeVisible();
  await expect(form.getByLabel("Amount", { exact: true })).toHaveValue("700");
  await expect(form.getByLabel("Service name", { exact: true })).toHaveValue("Booked follow-up");
  await submit().click();
  await expect(page.getByText("Price rule updated.", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).method, "PUT");
  assert.equal(writes.at(-1).pathname, "/api/doctor/managed-price-rules/removed-appointment");
  assert.equal(writes.at(-1).payload.code, "OPD_CONSULTATION");
  assert.equal(priceRules.filter(rule => rule.code === "OPD_CONSULTATION").length, 1);
  await expect(appointmentCard).toContainText("700");

  // Free-form appointment names cannot accidentally invent an unbillable OPD code.
  await choose("category", "APPOINTMENT");
  await form.getByLabel("Service name", { exact: true }).fill("Unsupported appointment service");
  await form.getByLabel("Amount", { exact: true }).fill("200");
  const countBeforeMissingType = writes.length;
  await submit().click();
  assert.equal(writes.length, countBeforeMissingType, "A consultation type is required for appointment rates.");
  await open();

  // Medical request names still support custom generated codes.
  await choose("category", "MEDICAL_REQUEST");
  await form.getByLabel("Service name", { exact: true }).fill("Referral letter");
  await form.getByLabel("Amount", { exact: true }).fill("125");
  await submit().click();
  await expect(page.getByText("Price rule created.", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).payload.code, "REQUEST_REFERRAL_LETTER");
  await expect(page.getByRole("button", { name: "View Referral letter price details", exact: true })).toBeVisible();
  await selectTemplate("Medical certificate");
  await form.getByLabel("Service name", { exact: true }).fill("Travel medical certificate");
  await form.getByLabel("Amount", { exact: true }).fill("150");
  await submit().click();
  await expect(page.getByText("Price rule created.", { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).payload.code, "REQUEST_MEDICAL_CERTIFICATE");
  await expect(page.getByRole("button", { name: "View Prescription copy price details", exact: true })).toHaveCount(0);
  assert.equal(removedRules.length, 1, "Restoring a consultation must leave separately removed medical services alone.");
  assert.deepEqual(errors, []);
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-secretary-prices-"));
  await page.screenshot({ path: path.join(screenshots, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await expect(appointmentCard).toBeVisible();
  await page.screenshot({ path: path.join(screenshots, "mobile.png"), fullPage: true });

  // The view is lazy-loaded, keyboard accessible, and preserves an unsaved price when switching.
  await form.getByLabel("Service name", { exact: true }).fill("Unsaved price");
  assert.equal(discountReads, 0);
  await page.getByRole("tab", { name: "Prices" }).press("ArrowRight");
  const discountTab = page.getByRole("tab", { name: "Discounts" });
  await expect(discountTab).toBeFocused();
  await expect(discountTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("No discount categories yet.")).toBeVisible();
  await expect(appointmentCard).toBeHidden();

  const discounts = page.getByRole("tabpanel", { name: "Discounts" });
  const dialog = page.getByRole("dialog");
  const confirmation = page.getByRole("alertdialog");
  const savedDiscount = (name) => discounts.getByRole("listitem").filter({ hasText: name });
  await discounts.getByRole("button", { name: "Add discount", exact: true }).click();
  await dialog.getByLabel("Discount name").fill("Senior Citizen");
  await page.screenshot({ path: path.join(screenshots, "discount-editor-mobile.png"), fullPage: true });
  const percentage = dialog.getByLabel("Percentage (%)");
  await percentage.fill("101");
  await dialog.getByRole("button", { name: "Add discount", exact: true }).click();
  assert.equal(discountWrites.length, 0, "Percentage discounts are capped at 100 percent.");
  await percentage.fill("20");
  await dialog.getByRole("button", { name: "Add discount", exact: true }).click();
  await expect(savedDiscount("Senior Citizen")).toContainText("20%");
  assert.deepEqual(discountWrites.at(-1).payload, { name: "Senior Citizen", valueType: "PERCENTAGE", value: 20 });

  await discounts.getByRole("button", { name: "Add discount", exact: true }).click();
  await dialog.getByLabel("Discount name").fill("PWD");
  await dialog.getByRole("combobox", { name: "Discount type" }).click();
  await dialog.getByRole("option", { name: "Fixed amount" }).click();
  await dialog.getByLabel("Amount (PHP)").fill("75.50");
  await dialog.getByRole("button", { name: "Add discount", exact: true }).click();
  await expect(savedDiscount("PWD")).toContainText("75.50");
  assert.equal(discountWrites.at(-1).payload.valueType, "FIXED_AMOUNT");

  const pwdRow = savedDiscount("PWD").getByRole("button");
  await pwdRow.press("Enter");
  await dialog.getByLabel("Amount (PHP)").fill("85");
  failNextDiscountWrite = true;
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Discount change could not be saved.");
  await expect(dialog.getByLabel("Amount (PHP)")).toHaveValue("85");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(savedDiscount("PWD")).toContainText("85.00");
  assert.equal(discountWrites.at(-1).method, "PUT");

  const seniorRow = savedDiscount("Senior Citizen").getByRole("button");
  await expect(discounts.getByRole("button", { name: "Remove discount" })).toHaveCount(0);
  await seniorRow.click();
  await page.screenshot({ path: path.join(screenshots, "discount-edit-mobile.png"), fullPage: true });
  await dialog.getByLabel("Discount name").fill("Unsaved name");
  const removeDiscount = dialog.getByRole("button", { name: "Remove discount" });
  await removeDiscount.click();
  await expect(dialog).toHaveCount(0);
  await expect(confirmation).toHaveAccessibleName("Remove Senior Citizen?");
  await expect(confirmation.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(dialog.getByLabel("Discount name")).toHaveValue("Unsaved name");
  await expect(removeDiscount).toBeFocused();
  await expect(savedDiscount("Senior Citizen")).toBeVisible();
  await removeDiscount.click();
  failNextDiscountWrite = true;
  await confirmation.getByRole("button", { name: "Remove discount" }).click();
  await expect(confirmation.getByRole("alert")).toHaveText("Discount change could not be saved.");
  await confirmation.getByRole("button", { name: "Remove discount" }).click();
  await expect(savedDiscount("Senior Citizen")).toHaveCount(0);
  await expect(savedDiscount("PWD")).toBeVisible();
  await expect(discounts.getByRole("button", { name: "Add discount" })).toBeFocused();
  assert.equal(discountWrites.at(-1).method, "DELETE");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(screenshots, "discounts-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: path.join(screenshots, "discounts-desktop.png"), fullPage: true });
  await discountTab.press("Home");
  await expect(page.getByRole("tab", { name: "Prices" })).toBeFocused();
  await expect(form.getByLabel("Service name", { exact: true })).toHaveValue("Unsaved price");
  assert.deepEqual(errors, []);
  console.log(`PASS: price rules plus named fixed and percentage discounts, mobile layout, keyboard tabs, edits, removal, and failure recovery. Screenshots: ${screenshots}`);
} finally {
  await browser?.close();
  await server.close();
}

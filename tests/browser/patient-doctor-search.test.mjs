// Run from the repository root: node tests/browser/patient-doctor-search.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { nativeSelect, selectDropdown } from "../helpers/searchableSelect.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter, Route, Routes} from 'react-router-dom';
  import {BookAppointmentPage} from '/src/pages/patient/BookAppointmentPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <MemoryRouter initialEntries={['/patient/doctors']}>
      <main className="p-4 sm:p-6">
        <Routes><Route path="/patient/doctors/:doctorId?" element={<BookAppointmentPage directoryMode/>}/></Routes>
      </main>
    </MemoryRouter>
  );
`;
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-doctor-search-browser"),
  plugins: [{
    name: "isolated-patient-doctor-search", enforce: "pre",
    resolveId(id) { if (id === "/doctor-search-fixture.jsx") return "/__doctor-search-fixture.jsx"; },
    load(id) {
      if (id === "/__doctor-search-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) {
        return "export function useRealtimeRefresh(){}";
      }
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/patient/doctors") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/doctor-search-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] } },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  const savedBio = `I care for children and their families.\n<img src=x onerror="globalThis.bioExecuted=true">\n${"A".repeat(180)}`;
  const doctors = [
    { id: "amelia", name: "Amelia Reyes", specialization: "PEDIATRICIAN", bio: savedBio, roomNumber: "101", methods: [] },
    { id: "gabriel", name: "Gabriel Santos", specialization: "INTERNAL MEDICINE", subSpecialization: "NEURO", bio: null, roomNumber: "202", methods: [] },
    { id: "lucia", name: "Lucia Navarro", specialization: "PEDIATRICIAN", roomNumber: "103", methods: [] },
    { id: "marco", name: "Marco Dela Cruz", specialization: "ENT", bio: " \n ", roomNumber: "104", methods: [] },
  ];
  await page.route("**/api/**", route => {
    const request = route.request();
    requests.push({ method: request.method(), path: new URL(request.url()).pathname });
    assert.equal(request.method(), "GET", "Searching the directory must not modify records.");
    assert.equal(new URL(request.url()).pathname, "/api/doctors");
    return route.fulfill({ json: { doctors } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/doctors`);
  const search = page.getByLabel("Search doctors", { exact: true });
  const field = page.getByRole("combobox", { name: "Field", exact: true });
  const cards = page.locator("article");
  await expect(cards).toHaveCount(4);
  await expect(page.getByText(savedBio, { exact: true })).toHaveCount(0);
  await expect(search).toHaveAttribute("placeholder", "Search doctors");
  await expect(nativeSelect(field)).toHaveValue("ALL");
  const desktopSearch = await search.boundingBox();
  const desktopField = await field.boundingBox();
  assert.ok(desktopSearch.x + desktopSearch.width <= desktopField.x, "Search should sit to the left of the field filter.");
  assert.ok(Math.abs(desktopSearch.y - desktopField.y) <= 4, "Desktop controls should share a row.");
  assert.equal(desktopSearch.height, 48, "Search should use the shared 48px control height.");
  assert.equal(desktopField.height, 48, "The field picker should match the search height.");

  // Search is case insensitive and trims outer whitespace for both names and specialties.
  await search.fill("  aMeLiA  ");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Dr. Amelia Reyes");
  await search.fill("Dr.   Reyes   PEDIATRICIAN");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Dr. Amelia Reyes");
  await search.fill("  pediatrician  ");
  await expect(cards).toHaveCount(2);
  await expect(page.getByText("Dr. Gabriel Santos", { exact: true })).toHaveCount(0);
  await search.fill("neuro");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("INTERNAL MEDICINE · NEURO");
  await expect(nativeSelect(field).locator('option[value="NEURO"]')).toHaveCount(0);
  await search.fill("pediatrician");

  // A search and selected specialty apply together, including an honest empty result.
  await selectDropdown(field, "INTERNAL MEDICINE");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText(/No doctors.*(match|found|listed)/)).toBeVisible();
  await search.fill("SaNtOs");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Dr. Gabriel Santos");
  await search.fill("");
  await expect(cards).toHaveCount(1);
  await selectDropdown(field, "ALL");
  await expect(cards).toHaveCount(4);
  await search.fill("doctor with no match");
  await expect(cards).toHaveCount(0);
  await expect(page.getByText(/No doctors.*(match|found|listed)/)).toBeVisible();
  await search.fill("   ");
  await expect(cards).toHaveCount(4);
  await search.fill("");

  const output = path.join(root, ".tmp/patient-doctor-search");
  await fs.mkdir(output, { recursive: true });
  await search.blur();
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 320, height: 844 });
  const mobileSearch = await search.boundingBox();
  const mobileField = await field.boundingBox();
  assert.ok(mobileField.y >= mobileSearch.y + mobileSearch.height, "Mobile controls should stack.");
  assert.ok(Math.abs(mobileSearch.x - mobileField.x) <= 2, "Mobile controls should align at the left edge.");
  assert.ok(Math.abs(mobileSearch.width - mobileField.width) <= 2, "Mobile controls should both fill the row.");
  assert.equal(mobileSearch.height, 48);
  assert.equal(mobileField.height, 48);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Directory must fit a 320px screen.");
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true, animations: "disabled" });

  // Filtering must preserve the directory's existing profile navigation.
  await search.fill("amelia");
  await cards.getByRole("button").click();
  await expect(page.getByRole("heading", { name: "Dr. Amelia Reyes", exact: true })).toBeVisible();
  const about = page.getByRole("heading", { name: "About the doctor", exact: true });
  await expect(about).toBeVisible();
  const biography = about.locator("..").locator("p");
  assert.equal(await biography.textContent(), savedBio, "The profile should display the doctor's saved text without interpreting markup.");
  assert.equal(await biography.evaluate(element => globalThis.getComputedStyle(element).whiteSpace), "pre-line", "The saved biography's line breaks should remain visible.");
  assert.equal(await biography.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => globalThis.bioExecuted), undefined);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), "Long biography text must fit a 320px screen.");
  await page.screenshot({ path: path.join(output, "profile-mobile.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Back to doctors", exact: true }).click();
  await expect(search).toBeVisible();
  for (const name of ["gabriel", "lucia", "marco"]) {
    await search.fill(name);
    await cards.getByRole("button").click();
    await expect(page.getByRole("heading", { name: "About the doctor", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Back to doctors", exact: true }).click();
  }
  await search.fill("");
  await expect(cards).toHaveCount(4);
  assert.deepEqual(errors, []);
  assert.equal(requests.length, 1, "Local filtering must reuse the loaded roster.");
  console.log("PASS: doctor search/filter, safe saved biography display, empty biography handling, profile navigation, one roster request, and 320px layout.");
} finally {
  await browser?.close();
  await server.close();
}

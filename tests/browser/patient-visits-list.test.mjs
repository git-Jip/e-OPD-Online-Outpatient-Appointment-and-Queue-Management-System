// Run from the repository root: node tests/browser/patient-visits-list.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { roleNavigation } from "../../client/src/components/navigation/dashboardNavigation.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));

const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter} from 'react-router-dom';
  import {AppointmentListPage} from '/src/pages/patient/AppointmentListPage.jsx';
  import {api} from '/src/services/api.js';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<BrowserRouter><AppointmentListPage/></BrowserRouter>);
`;

const doctor = { name: "Fictional Doctor", specialization: "Internal Medicine" };
const visit = (id, bookingPath, status, appointmentDate, startTime, queue) => ({
  id, bookingPath, status, appointmentDate, startTime,
  endTime: startTime ? "09:30" : null,
  createdAt: `${appointmentDate}T00:00:00.000Z`,
  updatedAt: `${appointmentDate}T12:00:00.000Z`,
  doctor, queue,
});
const appointments = [
  visit("clinic", "SCHEDULE", "IN_QUEUE", "2026-10-28", null, { queueNumber: 12 }),
  visit("booked", "APPOINTMENT", "CONFIRMED", "2026-10-29", "09:00", null),
  visit("past-clinic", "SCHEDULE", "COMPLETED", "2026-10-27", null, null),
  visit("past-booked", "APPOINTMENT", "CANCELLED", "2026-10-26", "09:00", null),
];

const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  logLevel: "error",
  plugins: [{
    name: "isolated-patient-visits",
    enforce: "pre",
    resolveId(id) { if (id === "/visits-fixture.jsx") return "/__visits-fixture.jsx"; },
    load(id) {
      if (id === "/__visits-fixture.jsx") return entry;
      if (id.replaceAll("\\", "/").endsWith("/hooks/useRealtimeRefresh.js")) {
        return "export function useRealtimeRefresh() {}";
      }
    },
    configureServer(instance) {
      instance.middlewares.use(async (req, res, next) => {
        if (req.url !== "/patient/appointments") return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><body><div id="root"></div><script type="module" src="/visits-fixture.jsx"></script></body></html>'));
      });
    },
  }, react()],
  resolve: { dedupe: ["react", "react-dom"] },
  server: {
    host: "127.0.0.1", port: 0,
    fs: { allow: [root, await fs.realpath(path.join(root, "client/node_modules"))] },
  },
  optimizeDeps: { entries: [], include: ["react", "react-dom/client", "react-router-dom", "axios"] },
});

let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ timezoneId: "Asia/Manila" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: new Date("2026-10-28T04:00:00Z") });
  await page.route("**/api/patient/appointments", (route) => route.fulfill({ json: { appointments } }));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/appointments`);

  assert.equal(roleNavigation.PATIENT.find((item) => item.to === "/patient/appointments").label, "My visits");
  await expect(page.getByRole("heading", { name: "My visits" })).toBeVisible();
  const clinic = page.locator("article").filter({ hasText: "Today's clinic queue" });
  const booked = page.locator("article").filter({ hasText: "Upcoming appointment" });
  await expect(clinic).toContainText("By schedule");
  await expect(clinic).toContainText("Oct 28, 2026 · Clinic queue");
  await expect(clinic).toContainText("Queue number");
  await expect(clinic).toContainText("12");
  await expect(clinic.getByRole("link", { name: "Open live queue" })).toHaveAttribute("href", "/patient/dashboard");
  await expect(booked).toContainText("By appointment");
  await expect(booked).toContainText("Oct 29, 2026 · 09:00-09:30");
  await expect(booked.getByText("Queue number", { exact: true })).toHaveCount(0);

  await clinic.getByRole("button", { name: "Leave queue" }).click();
  await expect(clinic).toContainText("Leave this clinic queue?");
  await expect(clinic).toContainText("This cancels your clinic visit and removes your queue number.");
  await clinic.getByRole("button", { name: "Stay in queue" }).click();
  await booked.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(booked).toContainText("Cancel this appointment?");

  await page.getByRole("button", { name: "Past (2)" }).click();
  const past = page.locator("article");
  await expect(past.filter({ hasText: "By schedule · Clinic queue" })).toHaveCount(1);
  await expect(past.filter({ hasText: "By appointment · 09:00-09:30" })).toHaveCount(1);
  assert.deepEqual(errors, []);
  console.log("PASS: patient visits distinguish booked appointments and clinic queues in active and past views.");
} finally {
  await browser?.close();
  await server.close();
}

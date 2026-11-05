// Run from the repository root: node tests/browser/patient-visits-list.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { roleNavigation } from "../../client/src/components/navigation/dashboardNavigation.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));

const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {BrowserRouter} from 'react-router-dom';
  import {AppointmentListPage} from '/src/pages/patient/AppointmentListPage.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(
    <BrowserRouter><main className="mx-auto max-w-6xl p-4 sm:p-8"><AppointmentListPage/></main></BrowserRouter>
  );
`;

const doctor = { name: "Gabriel Alexander Reyes", specialization: "Internal Medicine", roomNumber: null };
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
appointments[0].reasonForVisit = "Follow-up consultation and review of recent laboratory results.";
appointments[0].priority = { id: "clinic-priority", category: "PERSON_WITH_DISABILITY", status: "PENDING" };
appointments[1].doctor = {
  name: "Alexandra Catherine Mendoza de los Santos",
  specialization: "Internal Medicine",
  roomNumber: "203",
};
appointments[1].reasonForVisit = "Follow-up for recurring headaches and discussion of treatment options.";
appointments[2].reasonForVisit = "Routine follow-up consultation";
appointments[2].diagnosis = "Visit completed; continue the advised follow-up plan.";
appointments[3].reasonForVisit = "Review of laboratory results";
appointments[3].cancellationReason = "Unable to attend the scheduled time.";
appointments[0].createdAt = "2026-10-27T01:00:00.000Z";
appointments[1].createdAt = "2026-10-28T01:00:00.000Z";
appointments[2].createdAt = "2026-10-25T01:00:00.000Z";
appointments[3].createdAt = "2026-10-26T01:00:00.000Z";

const server = await createServer({
  configFile: false,
  root: path.join(root, "client"),
  logLevel: "error",
  cacheDir: path.join(root, "node_modules/.cache/patient-visits-browser"),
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
        res.end(await instance.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/visits-fixture.jsx"></script></body></html>'));
      });
    },
  }, react(), tailwindcss()],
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "Asia/Manila" });
  const errors = [], cancellations = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: new Date("2026-10-28T04:00:00Z") });
  await page.route("**/api/patient/appointments", (route) => route.fulfill({ json: { appointments } }));
  await page.route("**/api/patient/appointments/clinic/cancel", (route) => {
    cancellations.push({ method: route.request().method(), path: new URL(route.request().url()).pathname });
    appointments[0].status = "CANCELLED";
    appointments[0].queue.status = "CANCELLED";
    return route.fulfill({ json: { appointment: appointments[0] } });
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/patient/appointments`);

  assert.equal(roleNavigation.PATIENT.find((item) => item.to === "/patient/appointments").label, "My visits");
  await expect(page.getByRole("heading", { name: "My visits" })).toBeVisible();
  const appointmentTab = page.getByRole("button", { name: "By appointment", exact: true });
  const scheduleTab = page.getByRole("button", { name: "By schedule", exact: true });
  const pastTab = page.getByRole("button", { name: "History", exact: true });
  await expect(appointmentTab).toHaveAttribute("aria-pressed", "true");
  await expect(scheduleTab).toHaveAttribute("aria-pressed", "false");
  await expect(pastTab).toHaveAttribute("aria-pressed", "false");
  const clinic = page.locator("article").filter({ hasText: "Today's clinic queue" });
  const booked = page.locator("article").filter({ hasText: "Upcoming appointment" });
  await expect(page.locator("article")).toHaveCount(1);
  await expect(clinic).toHaveCount(0);
  await expect(booked).toContainText("By appointment");
  await expect(booked.getByText(/^confirmed$/i)).toHaveCount(0);
  await expect(booked).toContainText("Oct 29, 2026");
  await expect(booked).toContainText("9:00 AM – 9:30 AM");
  await expect(booked).toContainText("Room 203");
  await expect(page.locator("article").first()).toContainText("Alexandra Catherine Mendoza de los Santos");
  await expect(booked).toContainText("Please be at the clinic before your appointment time.");
  await expect(booked).toContainText("The secretary will call you when the doctor is ready.");
  await expect(booked.getByText("Queue number", { exact: true })).toHaveCount(0);

  await scheduleTab.click();
  await expect(appointmentTab).toHaveAttribute("aria-pressed", "false");
  await expect(scheduleTab).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(booked).toHaveCount(0);
  await expect(clinic).toContainText("By schedule");
  await expect(clinic).toContainText("Oct 28, 2026");
  await expect(clinic.getByText("Today's clinic queue", { exact: true })).toBeVisible();
  const queueBadge = clinic.getByRole("group", { name: "Queue number 12", exact: true });
  await expect(queueBadge).toBeVisible();
  await expect(queueBadge).toContainText("Queue no.");
  await expect(clinic.getByText("12", { exact: true })).toHaveCount(1);
  await expect(clinic.locator("time")).toHaveCount(0);
  await expect(clinic.getByRole("link", { name: "Open live queue" })).toHaveCount(0);
  await expect(clinic.getByText("Follow your turn on the dashboard.", { exact: true })).toHaveCount(0);
  await expect(clinic.getByText(/^in queue$/i)).toBeVisible();
  await expect(clinic).not.toContainText("Room null");

  const output = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-patient-visits-"));
  async function checkResponsiveLayout(width, name) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await expect(page.getByRole("heading", { name: "My visits" })).toBeVisible();
    if (await scheduleTab.getAttribute("aria-pressed") === "true") {
      await expect(queueBadge).toBeVisible();
      await expect(clinic.getByText("12", { exact: true })).toHaveCount(1);
      await expect(clinic.getByText(doctor.name, { exact: true })).toBeVisible();
      await expect(clinic.getByText("PERSON WITH DISABILITY · Pending approval", { exact: true })).toBeVisible();
      await expect(clinic.getByText(appointments[0].reasonForVisit, { exact: true })).toBeVisible();
      await expect(clinic).toContainText("Oct 28, 2026");
      await expect(clinic.getByRole("button", { name: "Leave queue", exact: true })).toBeVisible();
      if (width === 1440) {
        const clinicBox = await clinic.boundingBox();
        assert.ok(clinicBox.height <= 240, `Clinic queue card with a pending priority claim should stay compact on desktop; received ${clinicBox.height}px.`);
        console.log(`CLINIC CARD HEIGHT: ${clinicBox.height}px at ${width}px viewport.`);
      }
    }
    await expect.poll(() => page.locator("main").evaluate((element) => Number.parseFloat(globalThis.getComputedStyle(element).paddingLeft))).toBeGreaterThanOrEqual(16);
    const geometry = await page.evaluate(() => {
      const viewportWidth = globalThis.innerWidth;
      const overflow = [...globalThis.document.querySelectorAll("main article, main button, main a")]
        .filter((element) => element.getClientRects().length)
        .map((element) => ({ label: element.textContent.trim().slice(0, 80), rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.left < -1 || rect.right > viewportWidth + 1)
        .map(({ label, rect }) => ({ label, left: rect.left, right: rect.right }));
      return { viewportWidth, pageWidth: globalThis.document.documentElement.scrollWidth, overflow };
    });
    assert.ok(geometry.pageWidth <= width + 1, `${name} should not scroll horizontally: ${JSON.stringify(geometry)}`);
    assert.deepEqual(geometry.overflow, [], `${name} cards and actions should stay inside the viewport.`);
    if (width < 640 && await appointmentTab.getAttribute("aria-pressed") === "true") {
      const guidance = await booked.getByText(/Please be at the clinic before your appointment time/).boundingBox();
      const cancellation = await booked.getByRole("button", { name: "Cancel appointment", exact: true }).boundingBox();
      assert.ok(guidance.width >= width / 2, "Check-in guidance must retain readable width on small screens.");
      assert.ok(cancellation.y >= guidance.y + guidance.height - 1, "Mobile cancellation should follow the check-in guidance.");
    }
    const screenshot = path.join(output, `${name}.png`);
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });
    console.log(`SCREENSHOT: ${screenshot}`);
  }
  await checkResponsiveLayout(1440, "schedule-desktop");
  await checkResponsiveLayout(390, "schedule-mobile");
  await checkResponsiveLayout(320, "schedule-small-mobile");

  await clinic.getByRole("button", { name: "Leave queue" }).click();
  await expect(clinic).toContainText("Leave this clinic queue?");
  await expect(clinic).toContainText("This cancels your clinic visit and removes your queue number.");
  await clinic.getByRole("button", { name: "Stay in queue" }).click();
  await appointmentTab.click();
  await checkResponsiveLayout(1440, "appointment-desktop");
  await checkResponsiveLayout(390, "appointment-mobile");
  await checkResponsiveLayout(320, "appointment-small-mobile");
  await booked.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(booked).toContainText("Cancel this appointment?");

  // Appointments keep their reserved time and visit state, never their internal ticket.
  appointments[1].status = "IN_QUEUE";
  appointments[1].queue = { queueNumber: 981, status: "WAITING" };
  await page.reload();
  await expect(booked.getByText("Before your visit", { exact: true })).toBeVisible();
  await expect(booked.getByText("Waiting", { exact: true })).toHaveCount(0);
  await expect(booked).toContainText("9:00 AM – 9:30 AM");
  await expect(booked).not.toContainText("981");
  await expect(booked.getByText("Queue number", { exact: true })).toHaveCount(0);
  await expect(booked.getByRole("link", { name: "Open live queue" })).toHaveCount(0);
  await expect(booked.getByRole("button", { name: "Cancel appointment", exact: true })).toBeVisible();
  await expect(queueBadge).toHaveCount(0);

  appointments[1].queue.status = "CALLED";
  await page.reload();
  await expect(booked.getByText("The doctor is ready", { exact: true })).toBeVisible();
  await expect(booked.getByText("Please proceed to Room 203.", { exact: true })).toBeVisible();
  await expect(booked.getByText("Your turn", { exact: true })).toBeVisible();
  await expect(booked.getByRole("button", { name: "Cancel appointment", exact: true })).toHaveCount(0);
  await expect(booked).not.toContainText("981");
  await page.screenshot({ path: path.join(output, "appointment-called-mobile.png"), fullPage: true, animations: "disabled" });

  appointments[1].queue.status = "SERVING";
  await page.reload();
  await expect(booked.getByText("Consultation in progress", { exact: true })).toBeVisible();
  await expect(booked.getByText("In consultation", { exact: true })).toBeVisible();
  appointments[1].queue = null;
  appointments[1].status = "CHECKED_IN";
  await page.reload();
  await expect(booked.getByText("Waiting", { exact: true })).toHaveCount(0);
  await expect(booked.getByRole("button", { name: "Cancel appointment", exact: true })).toBeVisible();
  await expect(booked.getByText("Checked in", { exact: true })).toHaveCount(0);

  for (const [status, appointmentStatus] of [["CALLED", "IN_QUEUE"], ["SERVING", "IN_CONSULTATION"]]) {
    appointments[0].queue.status = status;
    appointments[0].status = appointmentStatus;
    await page.reload();
    await scheduleTab.click();
    await expect(queueBadge).toBeVisible();
    await expect(clinic.getByRole("button", { name: "Leave queue", exact: true })).toHaveCount(0);
  }
  appointments[0].queue.status = "WAITING";
  appointments[0].status = "IN_QUEUE";
  await page.reload();

  await pastTab.click();
  await expect(appointmentTab).toHaveAttribute("aria-pressed", "false");
  await expect(scheduleTab).toHaveAttribute("aria-pressed", "false");
  await expect(pastTab).toHaveAttribute("aria-pressed", "true");
  const past = page.locator("article");
  await expect(past.filter({ hasText: "By schedule · Clinic queue" })).toHaveCount(1);
  await expect(past.filter({ hasText: "By appointment · 9:00 AM – 9:30 AM" })).toHaveCount(1);
  await expect(past.first()).toContainText("By appointment · 9:00 AM – 9:30 AM");
  assert.ok(await past.first().innerText().then((text) => text.includes("Oct 26, 2026")), "Newest-created history must lead even when its visit date is older.");
  await expect(past.getByRole("button", { name: "Cancel appointment" })).toHaveCount(0);
  await checkResponsiveLayout(1440, "past-desktop");
  await checkResponsiveLayout(320, "past-small-mobile");
  for (let index = 1; index <= 5; index += 1) {
    appointments.push({
      ...visit(`archived-${index}`, "SCHEDULE", "COMPLETED", "2026-10-20", null, null),
      reasonForVisit: `Archived clinic visit ${index}`,
      createdAt: `2026-10-${String(20 - index).padStart(2, "0")}T01:00:00.000Z`,
    });
  }
  await page.reload();
  await pastTab.click();
  await expect(past).toHaveCount(5);
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  const previousHistory = page.getByRole("button", { name: "Previous page of visit history", exact: true });
  const nextHistory = page.getByRole("button", { name: "Next page of visit history", exact: true });
  await expect(previousHistory).toBeDisabled();
  await nextHistory.click();
  await expect(past).toHaveCount(2);
  await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await expect(nextHistory).toBeDisabled();
  await expect(past.first()).toContainText("Archived clinic visit 4");
  await previousHistory.click();
  await expect(past).toHaveCount(5);
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await nextHistory.click();
  await scheduleTab.click();
  await expect(nextHistory).toHaveCount(0);
  await pastTab.click();
  await expect(past).toHaveCount(5);
  await expect(page.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await scheduleTab.click();
  await clinic.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(clinic.getByText("Leave this clinic queue?", { exact: true })).toBeVisible();
  await clinic.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Clinic queue visit cancelled." })).toBeVisible();
  await expect(clinic).toHaveCount(0);
  assert.deepEqual(cancellations, [{ method: "PATCH", path: "/api/patient/appointments/clinic/cancel" }]);
  await pastTab.click();
  await expect(page.locator("article").filter({ hasText: "Follow-up consultation and review of recent laboratory results." })).toContainText(/cancelled/iu);

  // Returning after joining a clinic selects the new visit's schedule view.
  appointments[0].status = "IN_QUEUE";
  appointments[0].queue.status = "WAITING";
  await page.evaluate(() => globalThis.history.replaceState({
    usr: { bookingPath: "SCHEDULE", message: "Added to the clinic queue." }, key: "schedule-booking", idx: 0,
  }, "", globalThis.location.href));
  await page.reload();
  await expect(scheduleTab).toHaveAttribute("aria-pressed", "true");
  await expect(appointmentTab).toHaveAttribute("aria-pressed", "false");
  await expect(queueBadge).toBeVisible();
  await expect(booked).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Added to the clinic queue." })).toBeVisible();
  assert.deepEqual(errors, []);
  console.log("PASS: separate appointment and schedule views, schedule-booking return, clinic card under 240px, queue/date and priority details, cancellation, appointment guidance, five-row history pagination/reset, 12-hour times, and 1440/390/320px layouts.");
} finally {
  await browser?.close();
  await server.close();
}

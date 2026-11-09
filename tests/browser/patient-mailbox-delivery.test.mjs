/* global document, window */
// Runs the real dashboard inboxes with fictional responses; never contacts the app API.
// Run from the repository root: node tests/browser/patient-mailbox-delivery.test.mjs
import assert from "node:assert/strict";
import console from "node:console";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium, expect } from "@playwright/test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { build } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const { default: react } = await import(pathToFileURL(path.join(root, "client/node_modules/@vitejs/plugin-react/dist/index.js")));
const { default: tailwindcss } = await import(pathToFileURL(path.join(root, "client/node_modules/@tailwindcss/vite/dist/index.mjs")));
const entryId = path.join(root, "client/mailbox-fixture.jsx").replaceAll("\\", "/");
const origin = "http://mailbox.fixture.test";
const entry = `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {MemoryRouter} from 'react-router-dom';
  import {DashboardLayout} from '/src/layouts/DashboardLayout.jsx';
  import {api} from '/src/services/api.js';
  import '/src/styles.css';
  api.defaults.baseURL=location.origin+'/api';
  createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/patient/dashboard']}><DashboardLayout/></MemoryRouter>);
`;
const built = await build({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [{
    name: "isolated-patient-mailbox", enforce: "pre",
    resolveId(id) { if (id.replaceAll("\\", "/") === entryId) return entryId; },
    load(id) {
      if (id.replaceAll("\\", "/") === entryId) return entry;
      const normalized = id.replaceAll("\\", "/");
      if (normalized.endsWith("/contexts/AuthContext.jsx")) return `export function useAuth(){return {user:{id:'fictional-patient',role:'PATIENT',displayName:'Maya Patient',firstName:'Maya',lastName:'Patient',profileComplete:true},logout:async()=>{}}}`;
      if (normalized.endsWith("/hooks/useRealtimeRefresh.js")) return "export function useRealtimeRefresh(){}";
    },
  }, react(), tailwindcss()],
  resolve: { dedupe: ["react", "react-dom"] },
  build: { write: false, minify: false, lib: { entry: entryId, formats: ["iife"], name: "MailboxFixture" } },
});
const outputs = (Array.isArray(built) ? built : [built]).flatMap(result => result.output);
const script = outputs.filter(output => output.type === "chunk").map(output => output.code).join("\n");
const css = outputs.filter(output => output.type === "asset" && output.fileName.endsWith(".css"))
  .map(output => output.source).join("\n").replace(/@import[^;]+;/gu, "");

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 }, timezoneId: "Asia/Manila", acceptDownloads: true });
  const errors = [];
  const unexpected = [];
  const readIds = [];
  const downloadIds = [];
  let deleteReadCalls = 0;
  const removedDocuments = new Set();
  const mailboxDeleteCalls = [];
  let failMailboxDeletion = false;
  page.on("pageerror", (error) => errors.push(error.message));

  const fixture = (id, deliveryMethod, { status = "RELEASED", read = false } = {}) => ({
    id, requestType: "MEDICAL_CERTIFICATE", deliveryMethod, status,
    purpose: "School requirement", releasedAt: "2026-10-30T02:00:00Z",
    mailboxReadAt: read ? "2026-10-30T02:05:00Z" : null,
    document: { fileName: `${id}.pdf`, fileSize: 99, mimeType: "application/pdf", issuedDate: "2026-10-30", validUntil: null,
      uploadedAt: "2026-10-30T01:00:00Z", uploadedByDoctor: { id: "fictional-doctor", name: "Elena Doctor" } },
    patient: { name: "Maya Patient" }, appointment: null,
  });
  let requests = [
    fixture("pickup-unread", "HOSPITAL_PICKUP"), fixture("online-unread", "ONLINE"),
    fixture("pickup-second", "HOSPITAL_PICKUP"), fixture("online-read", "ONLINE", { read: true }),
    fixture("online-not-sent", "ONLINE", { status: "READY_FOR_RELEASE" }),
  ];
  const createdAt = "2026-10-30T02:00:00Z";
  let notifications = [
    { id: "unread", title: "Unread visit update", createdAt, readAt: null },
    { id: "read", title: "Read visit update", createdAt, readAt: createdAt },
  ];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    assert.equal(url.origin, origin, "The fixture never contacts a real service.");
    if (url.pathname === "/fixture.js") return route.fulfill({ contentType: "application/javascript", body: script });
    if (url.pathname === "/fixture.css") return route.fulfill({ contentType: "text/css", body: css });
    if (url.pathname === "/patient/dashboard") return route.fulfill({ contentType: "text/html", body:
      '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
    if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
    if (request.method() === "GET" && url.pathname === "/api/notifications") {
      return route.fulfill({ json: {
        notifications,
        unreadCount: notifications.filter((notice) => !notice.readAt).length,
        hasReadNotifications: notifications.some((notice) => notice.readAt),
      } });
    }
    if (request.method() === "DELETE" && url.pathname === "/api/notifications/read") {
      deleteReadCalls += 1;
      const before = notifications.length;
      notifications = notifications.filter((notice) => !notice.readAt);
      return route.fulfill({ json: { deletedCount: before - notifications.length } });
    }
    if (request.method() === "GET" && url.pathname === "/api/patient/profile") {
      return route.fulfill({ json: { profile: { hasMatchingPreviousRecord: false, recordConnected: false } } });
    }
    if (request.method() === "GET" && url.pathname === "/api/patient/record-claims") {
      return route.fulfill({ json: { claims: [] } });
    }
    if (request.method() === "GET" && url.pathname === "/api/patient/medical-requests") {
      return route.fulfill({ json: { requests: requests.filter(row => !removedDocuments.has(row.id)) } });
    }
    if (request.method() === "DELETE" && url.pathname === "/api/patient/medical-requests/mailbox") {
      const { requestIds } = request.postDataJSON();
      mailboxDeleteCalls.push(requestIds);
      if (failMailboxDeletion) return route.fulfill({ status: 503, json: { message: "Please retry removing documents." } });
      requestIds.forEach(id => removedDocuments.add(id));
      return route.fulfill({ json: { deletedCount: requestIds.length, deletedIds: requestIds } });
    }
    const readMatch = url.pathname.match(/^\/api\/patient\/medical-requests\/([^/]+)\/read$/);
    if (request.method() === "PATCH" && readMatch) {
      const id = readMatch[1];
      readIds.push(id);
      const index = requests.findIndex((record) => record.id === id && record.deliveryMethod === "ONLINE" && record.status === "RELEASED");
      if (index < 0) return route.fulfill({ status: 404, json: { message: "Document not found." } });
      requests[index] = { ...requests[index], mailboxReadAt: "2026-10-30T03:00:00Z" };
      return route.fulfill({ json: { request: requests[index] } });
    }
    const downloadMatch = url.pathname.match(/^\/api\/patient\/medical-requests\/([^/]+)\/document$/);
    if (request.method() === "GET" && downloadMatch) {
      const id = downloadMatch[1];
      downloadIds.push(id);
      if (!requests.some((record) => record.id === id && record.deliveryMethod === "ONLINE" && record.status === "RELEASED")) {
        return route.fulfill({ status: 404, json: { message: "Document not found." } });
      }
      return route.fulfill({ contentType: "application/pdf", body: Buffer.from("%PDF-1.4\nFictional mailbox document\n%%EOF") });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { message: "Unexpected fixture request." } });
  });
  const open = () => page.goto(`${origin}/patient/dashboard`);
  const mailbox = page.getByRole("button", { name: "Mailbox", exact: true });
  const notificationBell = page.getByRole("button", { name: "Notifications", exact: true });
  const deleteRead = page.getByRole("button", { name: "Clear", exact: true });
  const markAllRead = page.getByRole("button", { name: "Mark all as read", exact: true });

  await open();
  await expect(notificationBell).toHaveText("1");
  await notificationBell.click();
  await expect(markAllRead).toBeEnabled();
  await expect(deleteRead).toBeEnabled();
  await expect(deleteRead).toHaveAccessibleDescription("read notification only");
  await expect(page.getByText("Read visit update", { exact: true })).toBeVisible();
  await deleteRead.click();
  await expect(page.getByText("Unread visit update", { exact: true })).toBeVisible();
  await expect(page.getByText("Read visit update", { exact: true })).toHaveCount(0);
  await expect(deleteRead).toBeDisabled();
  await expect(notificationBell).toHaveText("1");
  assert.equal(deleteReadCalls, 1);
  await notificationBell.click();

  await expect(mailbox).toHaveText("1");
  await mailbox.click();
  await expect(page.getByText("1 unread • 2 total", { exact: true })).toBeVisible();
  await expect(page.getByRole("button").filter({ hasText: "online-unread.pdf" })).toBeVisible();
  await expect(page.getByRole("button").filter({ hasText: "online-read.pdf" })).toBeVisible();
  for (const excluded of ["pickup-unread.pdf", "pickup-second.pdf", "online-not-sent.pdf"]) {
    await expect(page.getByText(excluded, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByLabel("Unread", { exact: true })).toHaveCount(1);

  await page.getByRole("button").filter({ hasText: "online-unread.pdf" }).click();
  const dialog = page.getByRole("dialog", { name: "Medical Certificate", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("online-unread.pdf");
  await expect(dialog).toContainText("Your document is ready to download.");
  await expect.poll(() => readIds).toEqual(["online-unread"]);
  const downloadEvent = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download document", exact: true }).click();
  const downloaded = await downloadEvent;
  assert.equal(downloaded.suggestedFilename(), "online-unread.pdf");
  assert.deepEqual(downloadIds, ["online-unread"]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(mailbox).toHaveText("");
  await mailbox.click();
  await expect(page.getByText("2 documents • All read", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Unread", { exact: true })).toHaveCount(0);

  requests = [fixture("onsite-only", "HOSPITAL_PICKUP")];
  await open();
  await expect(mailbox).toHaveText("");
  await mailbox.click();
  await expect(page.getByText("Your mailbox is empty.", { exact: true })).toBeVisible();
  await expect(page.getByText("No released documents", { exact: true })).toBeVisible();
  await expect(page.getByText("onsite-only.pdf", { exact: true })).toHaveCount(0);

  requests = [fixture("mobile-online", "ONLINE"), fixture("mobile-onsite", "HOSPITAL_PICKUP")];
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  await notificationBell.click();
  await expect(markAllRead).toBeInViewport();
  await expect(deleteRead).toBeInViewport();
  await expect(deleteRead).toBeDisabled();
  await expect(page.getByText("Unread visit update", { exact: true })).toBeVisible();
  await notificationBell.click();
  await expect(mailbox).toHaveText("1");
  await mailbox.click();
  await expect(page.getByText("1 unread • 1 total", { exact: true })).toBeVisible();
  await expect(page.getByText("mobile-online.pdf", { exact: true })).toBeVisible();
  await expect(page.getByText("mobile-onsite.pdf", { exact: true })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Select mobile-online.pdf", exact: true }).check();
  assert.deepEqual(readIds, ["online-unread"], "selection never marks a document as read");
  await page.getByRole("button", { name: "Delete selected (1)", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete selected documents?", exact: true });
  await expect(confirm).toBeInViewport();
  await expect(confirm).toContainText("Hospital copies and payment history will be kept.");
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(mailboxDeleteCalls.length, 0);
  await expect(page.getByRole("checkbox", { name: "Select mobile-online.pdf", exact: true })).toBeChecked();

  failMailboxDeletion = true;
  await page.getByRole("button", { name: "Delete selected (1)", exact: true }).click();
  await confirm.getByRole("button", { name: "Delete document", exact: true }).click();
  await expect(confirm.getByRole("alert")).toHaveText("Please retry removing documents.");
  assert.equal(removedDocuments.size, 0);
  failMailboxDeletion = false;
  await confirm.getByRole("button", { name: "Delete document", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText("Your mailbox is empty.", { exact: true })).toBeVisible();
  await expect(mailbox).toHaveText("");
  assert.equal(requests.length, 2, "the source requests and documents remain retained");
  await open();
  await mailbox.click();
  await expect(page.getByText("Your mailbox is empty.", { exact: true })).toBeVisible();

  requests = Array.from({ length: 105 }, (_, index) => fixture(`bulk-${index}`, "ONLINE"));
  await page.setViewportSize({ width: 320, height: 568 });
  await open();
  await mailbox.click();
  await page.getByRole("checkbox", { name: "Select first 100", exact: true }).check();
  await expect(page.getByRole("button", { name: "Delete selected (100)", exact: true })).toBeInViewport();
  await expect(page.getByText("Only released online documents appear here.", { exact: true })).toBeInViewport();
  await expect(page.getByRole("checkbox", { name: "Select bulk-104.pdf", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Delete selected (100)", exact: true }).click();
  await expect(confirm).toBeInViewport();
  const screenshotDirectory = path.join(root, "node_modules/.cache/eopd-mailbox");
  await fs.mkdir(screenshotDirectory, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDirectory, "mobile-confirmation.png") });
  await confirm.getByRole("button", { name: "Delete documents", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Select all", exact: true })).toBeVisible();
  await expect(mailbox).toHaveText("5");
  await expect(page.getByText("bulk-100.pdf", { exact: true })).toBeVisible();
  assert.equal(mailboxDeleteCalls.at(-1).length, 100);
  assert.equal(requests.length, 105);
  await page.reload();
  await mailbox.click();
  await expect(page.getByText("bulk-0.pdf", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(6);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  assert.deepEqual(readIds, ["online-unread"]);
  assert.deepEqual(downloadIds, ["online-unread"]);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log("PASS notification preservation, online-only delivery/read/download, selection, cancel, deletion retry, refresh persistence, and bounded bulk deletion on mobile.");
} finally {
  if (browser) await browser.close();
}

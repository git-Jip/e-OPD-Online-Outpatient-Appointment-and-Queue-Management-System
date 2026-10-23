import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { realpath, mkdir } from "node:fs/promises";
import { createServer } from "../../client/node_modules/vite/dist/node/index.js";
import react from "../../client/node_modules/@vitejs/plugin-react/dist/index.js";

test("reconciliation preserves original evidence, retries the same uncertain decision and exposes incomplete cash totals", async ({ page }) => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const entry = `import React from 'react';import {createRoot} from 'react-dom/client';
    import {ReconciliationPanel} from '/src/lan/ReconciliationPanel.jsx';import {api} from '/src/services/api.js';
    api.defaults.baseURL=location.origin+'/api';
    createRoot(document.getElementById('root')).render(<ReconciliationPanel scope={{scopeId:'synthetic-scope',epoch:'1'}}/>);`;
  const server = await createServer({ configFile: false, root: `${root}/client`, logLevel: "error", plugins: [{
    name: "isolated-reconciliation", enforce: "pre", resolveId: id => id === "/fixture.jsx" ? "/__fixture.jsx" : null,
    load: id => id === "/__fixture.jsx" ? entry : null,
    configureServer(instance) { instance.middlewares.use(async (req, res, next) => {
      if (req.url !== "/") return next(); res.setHeader("Content-Type", "text/html");
      res.end(await instance.transformIndexHtml("/", '<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.jsx"></script></body></html>'));
    }); },
  }, react()], resolve: { dedupe: ["react", "react-dom"] },
    server: { host: "127.0.0.1", port: 0, fs: { allow: [root, await realpath(`${root}/client/node_modules`)] } },
    optimizeDeps: { entries: [], include: ["react", "react-dom/client", "axios"] } });
  const errors = [], sent = [];
  const summary = { ready: false, counts: { localSaved: "2", received: 2, applied: 1, resolved: 0, waiting: 0, review: 1, pending: 0 },
    totals: [{ collectorUserId: "synthetic-collector", collectorName: "Synthetic Collector", receiptSeries: "SYNTHETIC BOOK", observed: "200.30", applied: "100.15", matched: "0.00", unresolved: "100.15" }],
    items: [{ receiptId: "clinical", action: "SAVE_DIAGNOSIS", kind: "LOCAL_DIAGNOSIS_SAVED", state: "REVIEW" }], gateway: [], totalsIncomplete: false, integrityErrors: 0 };
  page.on("pageerror", e => errors.push(e.message));
  try {
    await server.listen(); const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === "POST") {
        sent.push(route.request().postDataJSON());
        if (sent.length === 1) return route.abort("failed");
        summary.items = []; summary.gateway = [{ id: "provider" }]; summary.totalsIncomplete = true; summary.integrityErrors = 1;
        return route.fulfill({ json: { state: "RESOLVED" } });
      }
      if (path.endsWith("/receipt/clinical")) return route.fulfill({ json: { evidenceHash: "a".repeat(64), currentHash: "b".repeat(64),
        original: { command: { diagnosis: "Synthetic original diagnosis" } }, current: { visit: { diagnosis: "Synthetic official diagnosis", status: "COMPLETED" } }, actions: ["RETAIN_CANONICAL"] } });
      if (path.endsWith("/provider/provider")) return route.fulfill({ json: { evidenceHash: "c".repeat(64), original: { amount: 10015, currency: "PHP", status: "paid" }, reviewedCheckouts: [] } });
      return route.fulfill({ json: summary });
    });
    await page.goto(origin);
    await expect(page.getByRole("heading", { name: "Check saved clinic work" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "PHP 200.30", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Review saved item" }).click();
    await expect(page.getByText("Synthetic original diagnosis", { exact: true })).toBeVisible();
    await expect(page.getByText("Synthetic official diagnosis", { exact: true })).toBeVisible();
    await page.getByLabel("Decision", { exact: true }).selectOption("RETAIN_CANONICAL");
    await page.getByLabel("Reason", { exact: true }).fill("Synthetic evidence compared with the official record");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Save review decision" }).click();
    await expect(page.getByRole("alert")).toContainText("result is unknown");
    await expect(page.getByLabel("Reason", { exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Check the same review result" }).click();
    expect(sent).toHaveLength(2); expect(sent[1]).toEqual(sent[0]);
    await expect(page.getByText("Some cash evidence could not be read. The displayed cash totals are incomplete.")).toBeVisible();
    await expect(page.getByText(/official records could not be fully verified/)).toBeVisible();
    await page.getByRole("button", { name: "Review payment evidence" }).click();
    await expect(page.getByText(/No completed matching checkout review is available/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save review decision" })).toBeDisabled();
    expect(await page.evaluate(async () => ({ storage: Object.values(globalThis.localStorage).join(" "), databases: (await globalThis.indexedDB.databases()).map(d => d.name) }))).toEqual({ storage: "", databases: [] });
    await mkdir("output/lan-phase9", { recursive: true });
    await page.screenshot({ path: "output/lan-phase9/reconciliation.png", fullPage: true });
    expect(errors).toEqual([]);
  } finally { await server.close(); }
});

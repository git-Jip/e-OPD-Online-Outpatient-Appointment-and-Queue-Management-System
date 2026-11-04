/* global window, document, btoa */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { chromium } from "@playwright/test";
import { PDFDocument, PDFName } from "../../client/node_modules/pdf-lib/cjs/index.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { createServer } = await import(pathToFileURL(path.join(root, "client/node_modules/vite/dist/node/index.js")));
const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-offline-certificate-"));
const server = await createServer({
  configFile: false, root: path.join(root, "client"), logLevel: "error",
  cacheDir: path.join(temporaryDirectory, "vite-cache"),
  server: { host: "127.0.0.1", port: 0 },
  optimizeDeps: { entries: [], include: ["pdf-lib"] },
  plugins: [{
    name: "offline-certificate-render-test",
    configureServer(instance) {
      instance.middlewares.use((req, res, next) => {
        if (req.url !== "/offline-certificate-test") return next();
        res.setHeader("Content-Type", "text/html");
        res.end("<!doctype html><html><body>Offline PDF renderer test</body></html>");
      });
    },
  }],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/offline-certificate-test`);
  const logo = await page.evaluate(async () => {
    window.renderer = await import("/src/components/medical/offlineCertificatePdf.js");
    return window.renderer.loadOfflineCertificateLogo();
  });
  assert.ok(logo?.startsWith("data:image/png;base64,"), "Bundled hospital logo should load without third-party resources");
  await context.setOffline(true);
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));
  const base64 = await page.evaluate(async (logoDataUrl) => {
    const canvas = document.createElement("canvas"); canvas.width = 280; canvas.height = 85;
    const drawing = canvas.getContext("2d"); drawing.lineWidth = 3; drawing.strokeStyle = "#172723";
    drawing.beginPath(); drawing.moveTo(8, 65); drawing.bezierCurveTo(200, -25, 50, 120, 260, 15); drawing.stroke();
    const pdf = await window.renderer.renderOfflineCertificatePdf({
      context: { patientId: "test-patient", patientName: "María 李 Test", doctorName: "Dr. Test Physician", licenseNumber: "0123456", specialization: "Internal Medicine", subSpecialization: "Gastroenterology" },
      draft: { template: "PATIENT_SCOPE_V1", statement: "The patient was examined for symptoms described during the consultation. Rest for two days is advised.\nFollow up with the clinic if symptoms persist.", recommendations: "", issueDate: "2026-01-01", validUntil: "", signature: [] },
      signature: { dataUrl: canvas.toDataURL("image/png") }, certificateNumber: "LOCAL-BROWSER-12345678", preview: false, logoDataUrl,
    });
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, logo);
  assert.deepEqual(requests, [], "PDF creation must work without any network requests");
  const bytes = Buffer.from(base64, "base64");
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(pdf.getPage(0).node.Resources().lookup(PDFName.of("XObject")).keys().length >= 3, "PDF includes hospital logo, Unicode text, and drawn signature");
  if (process.env.EOPD_KEEP_CERTIFICATE_TEST_PDF === "1") {
    const file = path.join(os.tmpdir(), "eopd-offline-certificate-visual-test.pdf");
    await fs.writeFile(file, bytes);
    process.stdout.write(`Visual test PDF: ${file}\n`);
  }
  process.stdout.write("Browser offline PDF test passed: Unicode names, bundled logo, drawn signature, and zero network requests.\n");
} finally {
  await browser?.close();
  await server.close();
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const client = path.join(root, "client");
const shared = path.join(root, "shared");
const { createServer } = await import(pathToFileURL(path.join(client, "node_modules/vite/dist/node/index.js")));
const normalize = (file) => path.resolve(file).replaceAll("\\", "/");

test("actual Vite config serves and watches shared imports without exposing server files", { timeout: 30_000 }, async () => {
  const id = randomUUID();
  const probeName = `__vite_shared_probe_${id}.js`;
  const probePath = path.join(shared, probeName);
  const importUrl = `/__vite_shared_import_${id}.js`;
  const importer = normalize(path.join(client, importUrl.slice(1)));
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-vite-shared-imports-"));
  let createdProbe = false;
  const server = await createServer({
    configFile: path.join(client, "vite.config.js"),
    configLoader: "runner",
    root: client,
    cacheDir,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [{
      name: "isolated-shared-import-probe",
      enforce: "pre",
      resolveId(value) { if (value === importUrl) return importer; },
      load(value) {
        if (normalize(value.split("?")[0]) === importer) {
          return `import { marker } from "../shared/${probeName}"; export { marker };`;
        }
      },
    }],
    server: { host: "127.0.0.1", port: 0, strictPort: false, open: false },
  });
  try {
    await server.listen();
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const allowed = server.config.server.fs.allow.map(normalize);
    assert.ok(allowed.includes(normalize(client)), "client files remain allowed");
    assert.ok(allowed.includes(normalize(shared)), "shared is explicitly allowed before any import resolves");
    assert.equal(server.config.server.fs.strict, true);

    const utility = await fetch(`${origin}/src/components/medical/medicalCertificateUtils.js`);
    assert.equal(utility.status, 200, "the certificate utility must transform in the real dev server");
    const utilityCode = await utility.text();
    const helperUrl = utilityCode.match(/["']([^"']*certificateRestPeriod\.js[^"']*)["']/u)?.[1];
    assert.ok(helperUrl, "the transformed module references the shared rest-period helper");
    const helper = await fetch(new URL(helperUrl, origin));
    assert.equal(helper.status, 200, "the browser can load the shared helper");
    assert.match(await helper.text(), /export(?:\s+function\s+certificateRestPeriodError|\s*\{[^}]*certificateRestPeriodError)/su);

    const restricted = await fetch(`${origin}/@fs/${normalize(path.join(root, "server/src/app.js"))}`);
    assert.equal(restricted.status, 403, "the sibling server folder must stay outside the allow list");

    assert.equal((await fetch(origin + importUrl)).status, 500, "a missing external shared import reproduces the dev failure");
    const observed = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        server.watcher.off("add", onAdd);
        reject(new Error("Vite did not observe a newly created shared module."));
      }, 8000);
      function onAdd(file) {
        if (normalize(file) !== normalize(probePath)) return;
        clearTimeout(timer);
        server.watcher.off("add", onAdd);
        resolve();
      }
      server.watcher.on("add", onAdd);
    });
    await fs.writeFile(probePath, "export const marker = 'shared-module-created';\n", { flag: "wx" });
    createdProbe = true;
    await observed;
    const recovered = await fetch(origin + importUrl);
    assert.equal(recovered.status, 200, "creating the watched shared file clears the failed import without restart");
    const recoveredCode = await recovered.text();
    assert.ok(recoveredCode.includes(probeName));
  } finally {
    if (createdProbe) await fs.unlink(probePath);
    await server.close();
  }
});

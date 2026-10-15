import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const client = fileURLToPath(new URL("../../client/", import.meta.url));
const dist = new URL("../../client/dist/", import.meta.url);
const build = fileURLToPath(new URL("../../client/scripts/render-build.mjs", import.meta.url));

function run(release, overrides = {}) {
  return spawnSync(process.execPath, [build], {
    cwd: client,
    env: {
      ...process.env,
      EOPD_STATIC_RELEASE: release,
      VITE_APPLICATION_MFA_RELEASE: "enabled",
      VITE_API_URL: "https://e-opd-production-api.onrender.com/api",
      VITE_CLERK_PUBLISHABLE_KEY: "pk_live_0123456789abcdef",
      VITE_DPO_EMAIL: "dpo@example.org",
      VITE_DPO_PHONE: "+63212345678",
      ...overrides,
    },
    encoding: "utf8",
  });
}

test("Render publishes a closed page until production build guards pass", async () => {
  await mkdir(dist, { recursive: true });
  await writeFile(new URL("old-app.js", dist), "stale application bundle");

  const closed = run("disabled");
  assert.equal(closed.status, 0, closed.stderr);
  assert.deepEqual(await readdir(dist), ["index.html"]);
  const page = await readFile(new URL("index.html", dist), "utf8");
  assert.match(page, /not yet available/);
  assert.doesNotMatch(page, /<script|registration|clerk|\/api|old-app\.js/i);

  const unknown = run("yes");
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /EOPD_STATIC_RELEASE must be disabled or enabled/);

  for (const [variables, error] of [
    [{ VITE_APPLICATION_MFA_RELEASE: "" }, /VITE_APPLICATION_MFA_RELEASE must be enabled/],
    [{ VITE_CLERK_PUBLISHABLE_KEY: "pk_test_0123456789abcdef" }, /Clerk live environment/],
    [{ VITE_API_URL: "https://other.example/api" }, /approved HTTPS API URL/],
    [{ VITE_DPO_EMAIL: "" }, /VITE_DPO_EMAIL must be the hospital-approved DPO email/],
    [{ VITE_DPO_PHONE: "" }, /VITE_DPO_PHONE must be the hospital-approved DPO phone/],
  ]) {
    const refused = run("enabled", variables);
    assert.notEqual(refused.status, 0);
    assert.match(`${refused.stdout}\n${refused.stderr}`, error);
  }

  const released = run("enabled");
  assert.equal(released.status, 0, `${released.stdout}\n${released.stderr}`);
  assert.ok((await readdir(dist)).includes("assets"));
  const assets = new URL("assets/", dist);
  const scripts = (await readdir(assets)).filter((name) => name.endsWith(".js"));
  const scriptText = (await Promise.all(scripts.map((name) => readFile(new URL(name, assets), "utf8")))).join("\n");
  assert.match(scriptText, /dpo@example\.org/);
  assert.match(scriptText, /\+63212345678/);

  const closedAgain = run("disabled");
  assert.equal(closedAgain.status, 0, closedAgain.stderr);
  assert.deepEqual(await readdir(dist), ["index.html"]);
});

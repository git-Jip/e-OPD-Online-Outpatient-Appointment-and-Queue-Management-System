import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const client = fileURLToPath(new URL("../../client/", import.meta.url));
const vite = fileURLToPath(new URL("../../client/node_modules/vite/bin/vite.js", import.meta.url));
const base = {
  ...process.env,
  EOPD_RELEASE_TARGET: "",
  EOPD_DEFENSE_PREVIEW: "1",
  VERCEL: "",
  VITE_APPLICATION_MFA_RELEASE: "",
  VITE_API_URL: "https://e-opd-bbhmc-defense-api.onrender.com/api",
  VITE_SUPABASE_URL: "https://hfrwxakipwfvicwwqnit.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_0123456789abcdef",
};

function build(overrides = {}) {
  return spawnSync(process.execPath, [vite, "build", "--configLoader", "runner"], {
    cwd: client,
    env: { ...base, ...overrides },
    encoding: "utf8",
  });
}

test("Render defense build accepts only Supabase Auth and its approved API", () => {
  for (const [overrides, expected] of [
    [{ VITE_SUPABASE_PUBLISHABLE_KEY: "invalid" }, /Supabase publishable key/],
    [{ VITE_API_URL: "https://e-opd-production-api.onrender.com/api" }, /approved HTTPS API URL/],
    [{ VITE_API_URL: "http://e-opd-bbhmc-defense-api.onrender.com/api" }, /approved HTTPS API URL/],
    [{ VITE_APPLICATION_MFA_RELEASE: "enabled" }, /cannot be enabled for a preview build/],
  ]) {
    const rejected = build(overrides);
    assert.notEqual(rejected.status, 0);
    assert.match(`${rejected.stdout}\n${rejected.stderr}`, expected);
  }

  const accepted = build();
  assert.equal(accepted.status, 0, `${accepted.stdout}\n${accepted.stderr}`);
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { sourceVersion } from "../../src/lan/qualification/version.js";

test("qualification changes when deployed HTML, CSS, images or staging settings change", async t => {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, "eopd-version-"));
  t.after(async () => {
    const resolved = await realpath(root);
    assert.equal(dirname(resolved), parent);
    assert.ok(basename(resolved).startsWith("eopd-version-"));
    await rm(resolved, { recursive: true });
  });
  for (const directory of ["client/src", "client/public/icons", "server/src", "server/prisma/lan", "server/scripts", "server/tests", "shared", "tests", "scripts"]) await mkdir(join(root, directory), { recursive: true });
  for (const file of ["client/index.html", "package.json", "server/package.json", "client/package.json", "server/package-lock.json", "client/package-lock.json", "client/vite.config.js", "server/prisma.config.ts", "server/prisma.lan.config.ts", "server/prisma/schema.prisma", "server/prisma/lan/schema.prisma", "render-defense.yaml", "client/src/styles.css", "client/public/icons/test.png"]) await writeFile(join(root, file), "original");
  const original = await sourceVersion(root);
  for (const file of ["client/index.html", "client/src/styles.css", "client/public/icons/test.png", "render-defense.yaml"]) {
    await writeFile(join(root, file), "changed");
    assert.notEqual((await sourceVersion(root)).fingerprint, original.fingerprint, file);
    await writeFile(join(root, file), "original");
  }
  for (const directory of ["client/src/node_modules", "client/src/generated", "client/src/dist"]) {
    await mkdir(join(root, directory));
    await writeFile(join(root, directory, "ignored.js"), "generated");
  }
  assert.equal((await sourceVersion(root)).fingerprint, original.fingerprint);
});

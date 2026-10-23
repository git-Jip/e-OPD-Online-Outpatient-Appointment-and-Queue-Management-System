import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
export async function sourceVersion(root = repositoryRoot) {
  const files = [];
  async function walk(path) {
    for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
      if (["generated", "node_modules", "dist"].includes(entry.name)) continue;
      const name = join(path, entry.name);
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile() && /\.(?:js|jsx|mjs|ts|prisma|sql|json|toml|ps1|sh)$/.test(name)) files.push(name);
    }
  }
  for (const path of ["client/src", "server/src", "server/prisma", "server/scripts", "server/tests", "shared", "tests", "scripts"]) await walk(path);
  for (const entry of await readdir(root)) if (/^(?:package(?:-lock)?\.json|eslint\.config\.[cm]?js|playwright.*\.config\.[cm]?js)$/.test(entry)) files.push(entry);
  files.push("server/package.json", "client/package.json", "server/package-lock.json", "client/package-lock.json", "client/vite.config.js",
    "server/prisma.config.ts", "server/prisma.lan.config.ts");
  const rows = [];
  for (const file of [...new Set(files)].sort()) rows.push([relative(root, join(root, file)).replaceAll("\\", "/"), digest(await readFile(join(root, file)))]);
  return { protocolVersion: 1, snapshotVersion: 1, fingerprint: digest(JSON.stringify(rows)), files: rows.length,
    cloudSchemaHash: digest(await readFile(join(root, "server/prisma/schema.prisma"))),
    localSchemaHash: digest(await readFile(join(root, "server/prisma/lan/schema.prisma"))) };
}

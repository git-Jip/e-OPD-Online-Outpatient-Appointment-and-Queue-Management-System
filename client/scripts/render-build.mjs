import { spawnSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const clientDirectory = fileURLToPath(new URL("../", import.meta.url));
const outputDirectory = fileURLToPath(new URL("../dist/", import.meta.url));
const release = process.env.EOPD_STATIC_RELEASE ?? "disabled";

if (release !== "disabled" && release !== "enabled") {
  throw new Error("EOPD_STATIC_RELEASE must be disabled or enabled.");
}

await rm(outputDirectory, { recursive: true, force: true });

if (release === "disabled") {
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(new URL("../dist/index.html", import.meta.url), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <title>e-OPD — Not yet available</title>
  </head>
  <body>
    <main>
      <h1>e-OPD is not yet available</h1>
      <p>The outpatient portal has not opened for patient use.</p>
    </main>
  </body>
</html>
`, "utf8");
} else {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: clientDirectory,
    env: { ...process.env, EOPD_RELEASE_TARGET: "production" },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

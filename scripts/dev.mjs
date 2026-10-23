import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  throw new Error("npm_execpath is unavailable. Start this project with npm run dev.");
}

const server = spawn(process.execPath, [npmCli, "--prefix", "server", "run", "dev"], {
  stdio: "inherit",
});
const processes = [server];

let shuttingDown = false;
let serverExited = false;

function shutDown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  for (const child of processes) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exitCode = exitCode;
}

function monitor(child) {
  child.on("error", (error) => {
    console.error("Unable to start an e-OPD development process.", error);
    shutDown(1);
  });

  child.on("exit", (code) => {
    if (child === server) serverExited = true;
    if (!shuttingDown) shutDown(code ?? 1);
  });
}

process.on("SIGINT", () => shutDown());
process.on("SIGTERM", () => shutDown());

monitor(server);

// Vite probes the API as soon as its page loads. Wait until Express accepts
// requests so a normal cold start does not print proxy connection errors.
const deadline = Date.now() + 90_000;
let apiReady = false;
while (!shuttingDown && !serverExited && Date.now() < deadline) {
  try {
    const response = await fetch("http://127.0.0.1:4000/api/health", {
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
      const body = await response.json();
      apiReady = body.status === "ok" && body.service === "e-OPD API";
      if (apiReady) break;
    }
  } catch { /* The server is still starting. */ }
  await delay(250);
}

if (apiReady && !shuttingDown && !serverExited) {
  const client = spawn(process.execPath, [npmCli, "--prefix", "client", "run", "dev"], {
    stdio: "inherit",
  });
  processes.push(client);
  monitor(client);
} else if (!shuttingDown && !serverExited) {
  console.error("The e-OPD API did not become ready at http://localhost:4000/api/health within 90 seconds.");
  shutDown(1);
}

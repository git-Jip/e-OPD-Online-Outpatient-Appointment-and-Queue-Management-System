import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  throw new Error("npm_execpath is unavailable. Start this project with npm run dev:tunnel.");
}

const rootDirectory = path.resolve(import.meta.dirname, "..");
const clientEnvFile = path.join(rootDirectory, "client", ".env");
const serverEnvFile = path.join(rootDirectory, "server", ".env");
const previewPwa = process.argv.includes("--preview-pwa");
const clientOrigin = previewPwa
  ? "http://localhost:4173"
  : "http://localhost:5173";
const hostPattern = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
const restartDelayMs = 2000;

let devProcesses = [];
let tunnelProcess = null;
let currentHost = "";
let shuttingDown = false;
let restoredEnv = null;

function resolveCloudflared() {
  if (process.env.CLOUDFLARED_PATH) {
    return process.env.CLOUDFLARED_PATH;
  }

  const installedPath = "C:/Program Files (x86)/cloudflared/cloudflared.exe";
  return existsSync(installedPath) ? installedPath : "cloudflared";
}

function killTree(child) {
  if (!child || child.killed || child.exitCode !== null) {
    return;
  }

  if (process.platform === "win32") {
    spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }

  child.kill();
}

async function getEnvValue(file, key) {
  try {
    const content = await readFile(file, "utf8");
    const pattern = new RegExp(`^${key}=(.*)` + "$", "m");
    const match = content.match(pattern);
    return match ? match[1].trim().replace(/^"|"$/g, "") : "";
  } catch {
    return "";
  }
}

async function setEnvValue(file, key, value) {
  let content;

  try {
    content = await readFile(file, "utf8");
  } catch {
    content = "";
  }

  const line = `${key}="${value}"`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  const next = pattern.test(content)
    ? content.replace(pattern, line)
    : `${content.replace(/\n?$/, "\n")}${line}\n`;

  if (next !== content) {
    await writeFile(file, next);
  }
}

async function syncTunnelHost(host) {
  /* A quick tunnel hostname dies with this process and never resolves
     again. Left behind in server/.env it stays the address the payment
     gateway sends patients back to on the next plain `npm run dev`, which
     is a page that cannot load. What the files said before the first
     rotation is kept here and put back on the way out. */
  restoredEnv ??= {
    tunnelHost: await getEnvValue(clientEnvFile, "EOPD_TUNNEL_HOST"),
    clientUrl: await getEnvValue(serverEnvFile, "CLIENT_URL"),
  };

  await setEnvValue(clientEnvFile, "EOPD_TUNNEL_HOST", host);
  await setEnvValue(serverEnvFile, "CLIENT_URL", `https://${host}`);
}

async function restoreLocalHost() {
  if (!restoredEnv) {
    return;
  }

  const { tunnelHost, clientUrl } = restoredEnv;
  restoredEnv = null;

  // A tunnel hostname inherited from an earlier run is as dead as the one
  // this run made, so neither is handed back.
  const keptHost = tunnelHost.endsWith(".trycloudflare.com") ? "" : tunnelHost;
  const keptUrl = !clientUrl || hostPattern.test(clientUrl) ? clientOrigin : clientUrl;

  await setEnvValue(clientEnvFile, "EOPD_TUNNEL_HOST", keptHost);
  await setEnvValue(serverEnvFile, "CLIENT_URL", keptUrl);
}

function stopDevProcesses() {
  for (const child of devProcesses) {
    killTree(child);
  }

  devProcesses = [];
}

function startDevProcesses() {
  const clientScript = previewPwa ? "preview" : "dev";
  devProcesses = [
    spawn(process.execPath, [npmCli, "--prefix", "server", "run", "dev"], { stdio: "inherit" }),
    spawn(process.execPath, [npmCli, "--prefix", "client", "run", clientScript], { stdio: "inherit" }),
  ];

  for (const child of devProcesses) {
    child.on("error", (error) => {
      console.error("Unable to start an e-OPD development process.", error);
      shutDown(1);
    });
  }
}

async function handleTunnelHost(host) {
  if (host === currentHost) {
    return;
  }

  const isRotation = currentHost !== "";
  currentHost = host;
  await syncTunnelHost(host);

  if (isRotation) {
    console.log(`\n[tunnel] Hostname rotated. Restarting the development servers for ${host}.`);
    stopDevProcesses();
  }

  startDevProcesses();
  console.log(`\n[tunnel] Public URL: https://${host}\n`);
}

function startTunnel() {
  tunnelProcess = spawn(
    resolveCloudflared(),
    ["tunnel", "--protocol", "http2", "--url", clientOrigin, "--no-autoupdate"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const readOutput = (chunk) => {
    const text = chunk.toString();
    const match = text.match(hostPattern);

    if (match) {
      handleTunnelHost(match[0].replace("https://", "")).catch((error) => {
        console.error("Unable to sync the tunnel hostname.", error);
        shutDown(1);
      });
    }
  };

  tunnelProcess.stdout.on("data", readOutput);
  tunnelProcess.stderr.on("data", readOutput);

  tunnelProcess.on("error", (error) => {
    console.error("Unable to start cloudflared.", error);
    shutDown(1);
  });

  tunnelProcess.on("exit", (code) => {
    if (shuttingDown) {
      return;
    }

    console.error(`\n[tunnel] cloudflared exited with code ${code}. Restarting in ${restartDelayMs}ms.`);
    setTimeout(startTunnel, restartDelayMs);
  });
}

function shutDown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  killTree(tunnelProcess);
  stopDevProcesses();
  process.exitCode = exitCode;
  restoreLocalHost().catch((error) => {
    console.error("Unable to restore the local development hostname.", error);
  });
}

process.on("SIGINT", () => shutDown());
process.on("SIGTERM", () => shutDown());

startTunnel();

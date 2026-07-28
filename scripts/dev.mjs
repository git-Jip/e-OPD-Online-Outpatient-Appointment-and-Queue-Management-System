import { spawn } from "node:child_process";

const npmCli = process.env.npm_execpath;

if (!npmCli) {
  throw new Error("npm_execpath is unavailable. Start this project with npm run dev.");
}

const processes = [
  spawn(process.execPath, [npmCli, "--prefix", "server", "run", "dev"], {
    stdio: "inherit",
  }),
  spawn(process.execPath, [npmCli, "--prefix", "client", "run", "dev"], {
    stdio: "inherit",
  }),
];

let shuttingDown = false;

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

for (const child of processes) {
  child.on("error", (error) => {
    console.error("Unable to start an e-OPD development process.", error);
    shutDown(1);
  });

  child.on("exit", (code) => {
    if (!shuttingDown && code && code !== 0) {
      shutDown(code);
    }
  });
}

process.on("SIGINT", () => shutDown());
process.on("SIGTERM", () => shutDown());

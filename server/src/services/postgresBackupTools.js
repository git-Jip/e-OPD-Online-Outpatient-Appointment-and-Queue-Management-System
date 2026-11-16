import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "../common/utils/AppError.js";

export function validateLocalRehearsalUrl(value) {
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !url.pathname || url.pathname === "/" || url.search || url.hash
  ) {
    throw new Error("Restore rehearsal requires a local PostgreSQL maintenance database.");
  }
  return url;
}

export async function resolvePostgresTool(configuredPath, toolName) {
  const candidates = [
    configuredPath,
    process.platform === "win32"
      ? `C:\\Program Files\\PostgreSQL\\17\\bin\\${toolName}.exe`
      : null,
    toolName,
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) || candidate.includes("/") || candidate.includes("\\")) {
      try {
        await fs.access(candidate);
      } catch {
        continue;
      }
    }
    return candidate;
  }

  throw new AppError(`${toolName} is not installed or configured.`, 500);
}

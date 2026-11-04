// Only activity metadata is kept here. No form values or request bodies are stored.
const writes = new Set();
let connectionAvailable = true;

export const connectionRestoredEvent = "eopd:connection-restored";
export const connectionLostEvent = "eopd:connection-lost";

export function setPwaConnectionAvailable(available) {
  const lost = connectionAvailable && !available;
  connectionAvailable = available;
  if (lost) globalThis.window?.dispatchEvent(new Event(connectionLostEvent));
}

export function isPwaConnectionAvailable() {
  return connectionAvailable;
}

export function beginPwaWrite(config) {
  if (["get", "head", "options"].includes((config.method ?? "get").toLowerCase())) return;
  if (!connectionAvailable) {
    const error = new Error("Reconnect to continue. Check the result of any earlier action before trying again.");
    error.code = "EOPD_CONNECTION_REQUIRED";
    throw error;
  }
  const token = {};
  config.pwaWriteToken = token;
  writes.add(token);
}

export function finishPwaWrite(config) {
  writes.delete(config?.pwaWriteToken);
}

export function hasPendingPwaWrites() {
  return writes.size > 0;
}

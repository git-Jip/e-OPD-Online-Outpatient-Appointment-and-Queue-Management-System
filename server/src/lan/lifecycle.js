import { createPrivateKey, X509Certificate } from "node:crypto";
import { createServer } from "node:https";
import { openLocalDatabase } from "./database.js";

export function validateLocalTls(config, tls, now = new Date()) {
  const certificate = new X509Certificate(tls.cert);
  if (!certificate.checkHost(config.hostname, { subject: "never" }) ||
      now < new Date(certificate.validFrom) || now >= new Date(certificate.validTo) ||
      !certificate.checkPrivateKey(createPrivateKey(tls.key))) {
    throw new Error("LAN certificate must be current, match its DNS name and private key.");
  }
}

export async function startLanService(config, tls, createHandler, onFailure = () => {}, initialize = async () => {}) {
  if (!config.enabled) throw new Error("LAN runtime is disabled.");
  validateLocalTls(config, tls);
  let server, database, shuttingDown, lockLost = false, started = false;
  const close = () => {
    shuttingDown ??= (async () => {
      if (server?.listening) {
        const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        server.closeAllConnections();
        await closed;
      }
      await database?.close();
    })();
    return shuttingDown;
  };
  try {
    database = await openLocalDatabase(config.databaseUrl, () => {
      lockLost = true;
      if (started) void close().catch(() => {});
      onFailure();
    });
    await initialize(database);
    server = createServer({ ...tls, minVersion: "TLSv1.2" }, createHandler(database));
    server.requestTimeout = 10000;
    server.headersTimeout = 10000;
    server.keepAliveTimeout = 3000;
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(config.port, config.bind, resolve);
    });
    if (lockLost || !database.isAlive()) throw new Error("Local database lock lost during startup.");
    started = true;
    server.on("error", () => { onFailure(); void close().catch(() => {}); });
    return { server, database, close };
  } catch (error) { await close(); throw error; }
}

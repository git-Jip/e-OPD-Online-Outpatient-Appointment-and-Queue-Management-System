import express from "express";
import helmet from "helmet";
import { join, extname } from "node:path";
import { readFileSync } from "node:fs";
import { createCloudGateway, cloudHealth } from "./cloudGateway.js";
import { retiredOfflineRouter } from "../routes/retiredOfflineRoutes.js";
import { createLocalAccessRouter } from "./security/routes.js";

export function createLanApp({ origin, staticRoot, database, access, preparation, queue, cloudOrigin, clerkOrigin }) {
  const app = express(), expectedHost = new URL(origin).host.toLowerCase();
  const index = readFileSync(join(staticRoot, "index.html"), "utf8").replace("<head>", '<head><meta name="eopd-runtime" content="lan">');
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.set("case sensitive routing", true);
  app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'", ...(clerkOrigin ? [clerkOrigin] : [])],
    connectSrc: ["'self'", ...(clerkOrigin ? [clerkOrigin, "https://*.clerk.com", "https://*.clerk.accounts.dev"] : [])],
    frameSrc: clerkOrigin ? [clerkOrigin, "https://challenges.cloudflare.com"] : ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"],
    objectSrc: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
  } } }));
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.headers.host?.toLowerCase() !== expectedHost || req.headers.origin && req.headers.origin !== origin) {
      return res.status(403).json({ code: "LAN_ORIGIN_REQUIRED" });
    }
    next();
  });
  app.get("/api/lan/v1/health", (_req, res) => res.json({ service: "eopd-lan", alive: true }));
  app.get("/api/lan/v1/bootstrap", (_req, res) => res.json({ runtime: "lan", protocolVersion: 1 }));
  app.get("/api/lan/v1/cloud-health", async (_req, res) => res.json({ online: cloudOrigin ? await cloudHealth(cloudOrigin) : false }));
  app.get("/api/lan/v1/ready", async (_req, res) => {
    try {
      await database.probe();
      res.json({ serviceReady: true, writeReady: false, reason: "LOCAL_PREPARATION_REQUIRED" });
    } catch {
      res.status(503).json({ serviceReady: false, writeReady: false, reason: "LOCAL_DATABASE_UNAVAILABLE" });
    }
  });
  // Terminal boundaries precede body parsing, identity and every domain module.
  app.use("/api/offline", retiredOfflineRouter);
  if (access) app.use("/api/lan/v1/access", createLocalAccessRouter({ access, origin }));
  if (preparation) app.use("/api/lan/v1/preparation", preparation);
  if (queue) app.use("/api/lan/v1/queue", queue);
  if (cloudOrigin) app.use("/api/cloud", createCloudGateway({ cloudOrigin, origin, database }));
  app.use("/api/lan/v1", (_req, res) => res.status(503).json({ code: "LOCAL_WORK_NOT_ENABLED" }));
  app.use((req, res, next) => {
    if (/^\/(?:api|socket\.io)(?:\/|$)/i.test(req.path)) return res.status(404).json({ code: "LAN_ROUTE_NOT_ALLOWED" });
    if (!["GET", "HEAD"].includes(req.method)) return res.status(405).json({ code: "LAN_METHOD_NOT_ALLOWED" });
    next();
  });
  app.use("/assets", express.static(join(staticRoot, "assets"), { index: false, dotfiles: "deny", immutable: true, maxAge: "1y",
    setHeaders: res => res.setHeader("Cache-Control", "public, max-age=31536000, immutable") }));
  app.get("/index.html", (_req, res) => res.type("html").send(index));
  app.get("/sw.js", (_req, res) => res.status(404).end());
  app.use(express.static(staticRoot, { index: false, dotfiles: "deny", setHeaders: res => res.setHeader("Cache-Control", "no-store") }));
  app.get(/.*/, (req, res) => {
    if (req.path.split("/").some(part => part.startsWith(".")) || extname(req.path)) return res.sendStatus(404);
    res.type("html").send(index);
  });
  app.use((_error, _req, res, _next) => res.status(400).json({ code: "LAN_REQUEST_REJECTED" }));
  return app;
}

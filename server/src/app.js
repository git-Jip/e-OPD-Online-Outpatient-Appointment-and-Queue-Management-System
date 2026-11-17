import express from "express";
import { getPublicFeedback } from "./controllers/patientFeedbackController.js";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { verifyCertificate } from "./controllers/medicalCertificateController.js";
import { isAllowedOrigin } from "./config/allowedOrigin.js";
import { env } from "./config/env.js";
import { migrationStagingMiddleware, migrationStagingClinicWritesEnabled } from "./security/migrationStagingPolicy.js";
import { publishDataChanged } from "./realtime.js";
import { adminRouter } from "./routes/adminRoutes.js";
import { authRouter } from "./routes/authRoutes.js";
import { dashboardRouter } from "./routes/dashboardRoutes.js";
import { doctorRouter } from "./routes/doctorRoutes.js";
import { doctorModuleRouter } from "./routes/doctorModuleRoutes.js";
import { notificationRouter } from "./routes/notificationRoutes.js";
import { retiredOfflineRouter } from "./routes/retiredOfflineRoutes.js";
import { pwaOfflineRouter } from "./routes/pwaOfflineRoutes.js";
import { patientRouter } from "./routes/patientRoutes.js";
import { payMongoWebhookRouter } from "./routes/payMongoWebhookRoutes.js";
import { staffRouter } from "./routes/staffRoutes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { auditRequestContext } from "./config/auditContext.js";
import { hospitalMaintenanceMiddleware, publicHospitalRestoreState, readHospitalRestoreState } from "./services/hospitalRecoveryState.js";

export const app = express();

app.use(helmet());
app.use(
  cors({
    exposedHeaders: ["X-Request-ID"],
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin is not allowed by CORS."));
    },
  }),
);
if (env.EOPD_MIGRATION_STAGING === "enabled") {
  app.use(express.json({ limit: "1mb" }));
  app.use(migrationStagingMiddleware);
}
app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));
app.get("/api/maintenance", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(publicHospitalRestoreState(await readHospitalRestoreState()));
});
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "e-OPD API", ...(env.EOPD_MIGRATION_STAGING === "enabled"
    ? { environment: "migration-staging", userEdits: migrationStagingClinicWritesEnabled(env) ? "clinic-only" : "disabled", backgroundJobs: "disabled" } : {}) });
});
app.use(hospitalMaintenanceMiddleware);
app.use(auditRequestContext);

app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

app.use((req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    next();
    return;
  }

  res.once("finish", () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      publishDataChanged();
    }
  });
  next();
});

// Older installed clients must never prepare or replay operational offline work.
// Retire these endpoints before identity middleware and request-body parsing.
app.use("/api/offline", retiredOfflineRouter);
app.use("/api/lan", retiredOfflineRouter);
app.use("/api/lan-sync", retiredOfflineRouter);
app.use("/api/clinic-outage", retiredOfflineRouter);

app.use("/api/webhooks", payMongoWebhookRouter);
app.use("/api/pwa", pwaOfflineRouter);
app.use(express.json({ limit: "1mb" }));
app.get("/api/feedback", rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }), getPublicFeedback);
app.get("/api/certificates/verify/:token", rateLimit({ windowMs: 60000, limit: 60, standardHeaders: true, legacyHeaders: false }), verifyCertificate);

app.use("/api/auth", authRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/doctors", doctorRouter);
app.use("/api/doctor", doctorModuleRouter);
app.use("/api/patient", patientRouter);
app.use("/api/staff", staffRouter);
app.use("/api/admin", adminRouter);

app.use(notFound);
app.use(errorHandler);

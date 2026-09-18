import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { clerkMiddleware } from "@clerk/express";
import { clerkEnv, env } from "./config/env.js";
import { adminRouter } from "./routes/adminRoutes.js";
import { authRouter } from "./routes/authRoutes.js";
import { dashboardRouter } from "./routes/dashboardRoutes.js";
import { doctorRouter } from "./routes/doctorRoutes.js";
import { doctorModuleRouter } from "./routes/doctorModuleRoutes.js";
import { notificationRouter } from "./routes/notificationRoutes.js";
import { patientRouter } from "./routes/patientRoutes.js";
import { payMongoWebhookRouter } from "./routes/payMongoWebhookRoutes.js";
import { staffRouter } from "./routes/staffRoutes.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";

export const app = express();

const allowedOrigins = new Set([env.CLIENT_URL]);

function isAllowedOrigin(origin) {
  if (!origin || allowedOrigins.has(origin)) {
    return true;
  }

  if (env.NODE_ENV === "production") {
    return false;
  }

  try {
    const { hostname, protocol } = new URL(origin);
    return (
      protocol === "http:" &&
      (hostname === "localhost" || hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("Origin is not allowed by CORS."));
    },
  }),
);
app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));

if (clerkEnv.isConfigured) {
  app.use(
    clerkMiddleware({
      publishableKey: env.CLERK_PUBLISHABLE_KEY,
      secretKey: env.CLERK_SECRET_KEY,
    }),
  );
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "e-OPD API" });
});

app.use("/api/webhooks", payMongoWebhookRouter);
app.use(express.json({ limit: "1mb" }));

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

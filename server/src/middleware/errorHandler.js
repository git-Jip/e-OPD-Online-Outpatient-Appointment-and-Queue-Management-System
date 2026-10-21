import jwt from "jsonwebtoken";
import { ZodError } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { safeClerkSyncFailure } from "../security/clerkSyncTrace.js";

const { JsonWebTokenError, TokenExpiredError } = jwt;

export function notFound(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

export function errorHandler(error, req, res, _next) {
  if (error.code === "CLINIC_SCOPE_PAUSED" || String(error.message).includes("CLINIC_SCOPE_PAUSED")) {
    return res.status(409).json({ code: "CLINIC_SCOPE_PAUSED", message: "This clinic action is paused while ownership or synchronization is being checked." });
  }
  if (error instanceof ZodError) {
    return res.status(400).json({
      message: "Please check the submitted information.",
      errors: error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  if (error instanceof TokenExpiredError || error instanceof JsonWebTokenError) {
    return res.status(401).json({ message: "Your session is invalid or expired." });
  }

  if (error.name === "MulterError") {
    return res.status(400).json({
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "Medical request documents must be 5 MB or smaller."
          : "The uploaded file could not be processed.",
    });
  }

  const statusCode = error.statusCode ?? 500;
  const isOperationalError = error instanceof AppError;

  if (statusCode >= 500 && req.clerkSyncTrace) {
    console.error(JSON.stringify(safeClerkSyncFailure(req.clerkSyncTrace, error, statusCode)));
  } else if (statusCode >= 500 && !isOperationalError) {
    console.error(error);
  }

  return res.status(statusCode).json({
    message:
      statusCode >= 500 && !isOperationalError
        ? "An unexpected error occurred."
        : (error.message ?? "The request could not be completed."),
    details: statusCode < 500 ? error.details : undefined,
  });
}

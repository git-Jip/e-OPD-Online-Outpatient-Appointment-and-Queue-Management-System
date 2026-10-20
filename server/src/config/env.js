import "dotenv/config";
import { z } from "zod";
import { offlineClinicReleaseSchema } from "./offlineClinic.js";
import { readOfflineKeys } from "./offlineKeys.js";

function isRealPublishableKey(value) {
  return /^pk_(test|live)_[A-Za-z0-9_-]{10,}$/.test(value ?? "");
}

function isRealSecretKey(value) {
  return /^sk_(test|live)_[A-Za-z0-9_-]{10,}$/.test(value ?? "");
}

function getKeyEnvironment(value) {
  return /^(?:pk|sk)_(test|live)_/.exec(value ?? "")?.[1] ?? null;
}

function isRealWebhookSecret(value) {
  return /^whsec_/.test(value ?? "") || (value?.length ?? 0) >= 16;
}

const optionalNonEmptyString = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).optional(),
);

const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().int().positive().default(4000),
    CLIENT_URL: z.string().url().default("http://localhost:5173"),
    JWT_SECRET: z.string().min(32),
    JWT_EXPIRES_IN: z.string().default("8h"),
    CLERK_PUBLISHABLE_KEY: z.string().min(1).optional(),
    CLERK_SECRET_KEY: z.string().min(1).optional(),
    PATIENT_ACCOUNT_PAIRING_SECRET: optionalNonEmptyString,
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    SMTP_FROM: z.string().min(1).optional(),
    BACKUP_DIRECTORY: z.string().min(1).default("storage/backups"),
    BACKUP_ENCRYPTION_KEY: z.string().min(32).optional(),
    EOPD_OFFSITE_BACKUP_RELEASE: z.enum(["disabled", "enabled"]).default("disabled"),
    EOPD_OFFLINE_CLINIC_RELEASE: offlineClinicReleaseSchema,
    OFFLINE_GRANT_KEYS: optionalNonEmptyString,
    OFFLINE_RECOVERY_KEYS: optionalNonEmptyString,
    B2_KEY_ID: optionalNonEmptyString,
    B2_APPLICATION_KEY: optionalNonEmptyString,
    PG_DUMP_PATH: z.string().min(1).optional(),
    PG_RESTORE_PATH: z.string().min(1).optional(),
    EXPORT_DIRECTORY: z.string().min(1).default("storage/exports"),
    STORAGE_DRIVER: z.enum(["local", "supabase"]).default("local"),
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
    SUPABASE_STORAGE_BUCKET: z
      .string()
      .min(1)
      .default("e-opd-medical-requests"),
    SUPABASE_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
    PAYMONGO_SECRET_KEY: z.string().min(1).optional(),
    PAYMONGO_PUBLIC_KEY: z.string().min(1).optional(),
    PAYMONGO_WEBHOOK_SECRET: z.string().min(1).optional(),
    PAYMONGO_PAYMENT_METHOD_TYPES: z
      .string()
      .min(1)
      .default("card,gcash,grab_pay,paymaya"),
    PAYMONGO_API_BASE_URL: z
      .string()
      .url()
      .default("https://api.paymongo.com/v1"),
    PHILSMS_API_TOKEN: optionalNonEmptyString,
    PHILSMS_SENDER_ID: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z
        .string()
        .trim()
        .min(1)
        .max(11)
        .regex(
          /^[A-Za-z0-9]+$/,
          "Use an alphanumeric Sender ID of up to 11 characters.",
        )
        .optional(),
    ),
    PHILSMS_API_BASE_URL: z
      .string()
      .url()
      .default("https://dashboard.philsms.com/api/v3"),
    PHILSMS_REQUEST_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10000),
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
  })
  .superRefine((input, context) => {
    if (input.NODE_ENV === "production" && !input.BACKUP_ENCRYPTION_KEY) {
      context.addIssue({
        code: "custom",
        path: ["BACKUP_ENCRYPTION_KEY"],
        message:
          "A separate backup encryption key is required in production.",
      });
    }

    if (input.EOPD_OFFSITE_BACKUP_RELEASE === "enabled") {
      for (const field of ["BACKUP_ENCRYPTION_KEY", "B2_KEY_ID", "B2_APPLICATION_KEY"]) {
        if (!input[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: "Offsite backup requires its server-only encryption and B2 keys.",
          });
        }
      }
      if (input.STORAGE_DRIVER !== "supabase") {
        context.addIssue({
          code: "custom",
          path: ["STORAGE_DRIVER"],
          message: "Offsite backup requires private Supabase medical storage.",
        });
      }
    }

    if (input.NODE_ENV === "production") {
      if (input.STORAGE_DRIVER !== "supabase") {
        context.addIssue({
          code: "custom",
          path: ["STORAGE_DRIVER"],
          message: "Supabase Storage is required in production.",
        });
      }

      if (!isRealPublishableKey(input.CLERK_PUBLISHABLE_KEY)) {
        context.addIssue({
          code: "custom",
          path: ["CLERK_PUBLISHABLE_KEY"],
          message: "A valid Clerk publishable key is required in production.",
        });
      }

      if (!isRealSecretKey(input.CLERK_SECRET_KEY)) {
        context.addIssue({
          code: "custom",
          path: ["CLERK_SECRET_KEY"],
          message: "A valid Clerk secret key is required in production.",
        });
      }

      const publishableKeyEnvironment = getKeyEnvironment(
        input.CLERK_PUBLISHABLE_KEY,
      );
      const secretKeyEnvironment = getKeyEnvironment(input.CLERK_SECRET_KEY);
      if (
        publishableKeyEnvironment &&
        secretKeyEnvironment &&
        publishableKeyEnvironment !== secretKeyEnvironment
      ) {
        context.addIssue({
          code: "custom",
          path: ["CLERK_SECRET_KEY"],
          message:
            "Clerk publishable and secret keys must belong to the same environment.",
        });
      }
    }

    if (input.STORAGE_DRIVER === "supabase") {
      for (const field of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
        if (!input[field]) {
          context.addIssue({
            code: "custom",
            path: [field],
            message:
              "Supabase URL and service role key are required when STORAGE_DRIVER is supabase.",
          });
        }
      }
    }

    if (input.NODE_ENV === "production" && input.PAYMONGO_SECRET_KEY) {
      const missingPayMongoFields = [
        "PAYMONGO_PUBLIC_KEY",
        "PAYMONGO_WEBHOOK_SECRET",
      ].filter((field) => !input[field]);

      for (const field of missingPayMongoFields) {
        context.addIssue({
          code: "custom",
          path: [field],
          message:
            "Payment gateway public key and webhook secret are required when online payments are enabled in production.",
        });
      }
    }

  });

export const env = envSchema.parse(process.env);
// Parse purpose-specific keys at startup without leaking malformed key inputs.
export const offlineKeys = readOfflineKeys(env);

export const clerkEnv = {
  isConfigured:
    isRealPublishableKey(env.CLERK_PUBLISHABLE_KEY) &&
    isRealSecretKey(env.CLERK_SECRET_KEY),
};

export function isLegacyPasswordAuthEnabled(nodeEnv = env.NODE_ENV) {
  return nodeEnv === "test";
}

export const mailEnv = {
  isConfigured: Boolean(
    env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.SMTP_FROM,
  ),
};

export const payMongoEnv = {
  isConfigured: isRealSecretKey(env.PAYMONGO_SECRET_KEY),
  hasPublicKey: isRealPublishableKey(env.PAYMONGO_PUBLIC_KEY),
  hasWebhookSecret: isRealWebhookSecret(env.PAYMONGO_WEBHOOK_SECRET),
  paymentMethodTypes: env.PAYMONGO_PAYMENT_METHOD_TYPES.split(",")
    .map((method) => method.trim())
    .filter(Boolean),
};

export const philSmsEnv = {
  isConfigured:
    env.NODE_ENV !== "test" &&
    Boolean(env.PHILSMS_API_TOKEN && env.PHILSMS_SENDER_ID),
  apiToken: env.PHILSMS_API_TOKEN,
  senderId: env.PHILSMS_SENDER_ID,
  apiBaseUrl: env.PHILSMS_API_BASE_URL.replace(/\/$/, ""),
  requestTimeoutMs: env.PHILSMS_REQUEST_TIMEOUT_MS,
};

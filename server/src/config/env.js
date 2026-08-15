import "dotenv/config";
import { z } from "zod";

function isRealPublishableKey(value) {
  return /^pk_(test|live)_/.test(value ?? "");
}

function isRealSecretKey(value) {
  return /^sk_(test|live)_/.test(value ?? "");
}

const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    PORT: z.coerce.number().int().positive().default(4000),
    CLIENT_URL: z.string().url().default("http://localhost:5173"),
    JWT_SECRET: z.string().min(32),
    JWT_EXPIRES_IN: z.string().default("1h"),
    CLERK_PUBLISHABLE_KEY: z.string().min(1).optional(),
    CLERK_SECRET_KEY: z.string().min(1).optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    SMTP_FROM: z.string().min(1).optional(),
    BACKUP_DIRECTORY: z.string().min(1).default("storage/backups"),
    BACKUP_ENCRYPTION_KEY: z.string().min(32).optional(),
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

    if (input.NODE_ENV === "production") {
      const missingSmtpFields = [
        "SMTP_HOST",
        "SMTP_USER",
        "SMTP_PASS",
        "SMTP_FROM",
      ].filter((field) => !input[field]);

      for (const field of missingSmtpFields) {
        context.addIssue({
          code: "custom",
          path: [field],
          message:
            "SMTP email settings are required in production for password reset delivery.",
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
  });

export const env = envSchema.parse(process.env);

export const clerkEnv = {
  isConfigured:
    isRealPublishableKey(env.CLERK_PUBLISHABLE_KEY) &&
    isRealSecretKey(env.CLERK_SECRET_KEY),
};

export const mailEnv = {
  isConfigured: Boolean(
    env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.SMTP_FROM,
  ),
};

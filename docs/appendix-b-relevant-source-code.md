# Appendix B. Relevant Source Code

The excerpts below are reproduced verbatim from the e-OPD codebase. Each one is identified by its file and line range so it can be checked against the repository. The appendix is organized the way the system is built: the database and access-control foundations first, then the maintenance module, the major clinical processes, queue management, and report generation. Supporting code that only serializes rows for the interface, and the React client, are omitted; what remains is the code that carries a business rule.

## Contents

- **Database**
  - Database Connection
  - Environment Validation
  - Serializable Transaction Helper
- **Access Control**
  - Request Authentication
  - Role And Permission Authorization
  - Multi-Factor Authentication Policy
- **Maintenance Module**
  - Read Managed Users
  - Create Managed User
  - Update Managed User Status
  - Archive User
  - Read Service Price Rules
  - Create Service Price Rule
  - Update Service Price Rule
- **Major Process**
  - Book Patient Appointment
  - Appointment Check-In
  - Walk-In Patient Registration
  - Create Draft Consultation Bill
  - Record Clinic Payment
  - Verify Online Payment
- **Queue Management**
  - Queue Serving Order
  - Assign Queue Entry
  - Update Queue Entry Status
  - Verify Priority Claim
  - Third-In-Line SMS Alert
  - Automatic Queue Session Closure
  - Real-Time Change Broadcast
- **Report Generation**
  - Build Report Data Set
  - Comma-Separated Value Conversion
  - Create Report
  - Download Report

## Database

### Database Connection

One Prisma client over a PostgreSQL pool adapter, created once and reused by every service.

`server/src/config/prisma.js` lines 1-7

```js
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { env } from "./env.js";

const adapter = new PrismaPg(env.DATABASE_URL);

export const prisma = new PrismaClient({ adapter });
```

### Environment Validation

Every external dependency is declared as an environment variable and validated at startup, so a missing key fails immediately with a named field instead of crashing later inside a request.

`server/src/config/env.js` lines 1-203

```js
import "dotenv/config";
import { z } from "zod";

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

    if (input.NODE_ENV === "production") {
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
```

### Serializable Transaction Helper

Shared retry wrapper for the transactions that must not interleave: queue numbering, booking, and payment settlement.

`server/src/common/utils/transaction.js` lines 1-54

```js
const DEFAULT_MAX_RETRIES = 2;

export function isSerializationConflict(error) {
  return (
    error?.code === "P2034" ||
    (error?.code === "P2010" &&
      ["40001", "40P01"].includes(
        error.meta?.driverAdapterError?.cause?.originalCode,
      ))
  );
}

/**
 * Runs a database operation at serializable isolation and retries conflicts
 * that are safe to replay from a fresh snapshot.
 */
export async function runSerializableTransaction(
  database,
  operation,
  { retryCodes = ["P2034"], maxRetries = DEFAULT_MAX_RETRIES } = {},
) {
  const retryableCodes = new Set(retryCodes);

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await database.$transaction(operation, {
        isolationLevel: "Serializable",
      });
    } catch (error) {
      if (
        (!retryableCodes.has(error.code) &&
          !(retryableCodes.has("P2034") && isSerializationConflict(error))) ||
        attempt >= maxRetries
      ) {
        throw error;
      }
    }
  }
}

/**
 * Serializes workflows that can create either a Patient row or a record claim
 * for the same account. The database cannot express that cross-table invariant
 * as a unique constraint, so both workflows take the same User row lock before
 * checking either table.
 */
export async function lockUserForUpdate(transaction, userId) {
  await transaction.$queryRaw`
    SELECT "id"
    FROM "User"
    WHERE "id" = ${userId}::uuid
    FOR UPDATE
  `;
}
```

## Access Control

### Request Authentication

Clerk is the only runtime identity provider. The session token is verified, the local account is loaded, and personnel multi-factor authentication is enforced before any route handler runs.

`server/src/middleware/auth.js` lines 1-124

```js
import { getAuth } from "@clerk/express";
import { reverificationError } from "@clerk/shared/authorization-errors";
import { AppError } from "../common/utils/AppError.js";
import {
  clerkEnv,
  isLegacyPasswordAuthEnabled,
} from "../config/env.js";
import { prisma } from "../config/prisma.js";
import {
  getSessionVersion,
  verifyAccessToken,
} from "../services/authService.js";
import {
  hasVerifiedSecondFactor,
  requiresPersonnelMfa,
} from "../security/mfaPolicy.js";

const clerkIdentityPrefix = "clerk:";

export function enforcePersonnelMfa(auth, role) {
  if (!requiresPersonnelMfa(role) || hasVerifiedSecondFactor(auth)) {
    return;
  }

  throw new AppError(
    "Complete authenticator verification before accessing hospital tools.",
    403,
    { code: "PERSONNEL_MFA_REQUIRED" },
  );
}

async function authenticateLegacyTestToken(req) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    throw new AppError("Authentication is required.", 401);
  }

  const token = authorization.slice(7);
  const payload = verifyAccessToken(token);
  if (typeof payload === "string" || typeof payload.sub !== "string") {
    throw new AppError("Your session is invalid or expired.", 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      status: true,
      passwordHash: true,
      role: {
        select: {
          code: true,
          isActive: true,
        },
      },
    },
  });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError("Your account is unavailable.", 401);
  }
  if (payload.sessionVersion !== getSessionVersion(user.passwordHash)) {
    throw new AppError("Your session is invalid or expired.", 401);
  }

  req.auth = {
    userId: payload.sub,
    role: user.role.code,
  };
}

export async function authenticate(req, _res, next) {
  if (isLegacyPasswordAuthEnabled()) {
    await authenticateLegacyTestToken(req);
    next();
    return;
  }

  if (!clerkEnv.isConfigured) {
    throw new AppError("Clerk authentication is not configured.", 503);
  }

  if (!req.headers.authorization?.startsWith("Bearer ")) {
    throw new AppError("Authentication is required.", 401);
  }

  const clerkAuth = getAuth(req, { acceptsToken: "session_token" });
  if (!clerkAuth.isAuthenticated || !clerkAuth.userId) {
    throw new AppError("Your Clerk session is invalid or expired.", 401);
  }

  const user = await prisma.user.findUnique({
    where: { firebaseUid: `${clerkIdentityPrefix}${clerkAuth.userId}` },
    select: {
      id: true,
      status: true,
      role: {
        select: {
          code: true,
          isActive: true,
        },
      },
    },
  });

  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError(
      "Your account is unavailable or has not been linked to e-OPD.",
      401,
    );
  }

  enforcePersonnelMfa(clerkAuth, user.role.code);

  // Clerk stores a callable auth accessor on req.auth. Keep it intact so
  // downstream step-up checks can call getAuth(req), while exposing the local
  // database identity expected by the existing controllers.
  Object.assign(req.auth, {
    clerkUserId: clerkAuth.userId,
    userId: user.id,
    role: user.role.code,
  });

  next();
}
```

### Role And Permission Authorization

Step-up reverification, role guards, database-backed permission checks, and the patient profile gate.

`server/src/middleware/auth.js` lines 126-218

```js
export function enforceStrictReverification(auth, res, next) {
  if (!auth.has({ reverification: "strict_mfa" })) {
    return res.status(403).json(reverificationError("strict_mfa"));
  }

  next();
}

export function getRoleReverificationPreset(role) {
  return role === "PATIENT" ? "strict" : "strict_mfa";
}

export function enforceRoleReverification(auth, role, res, next) {
  const reverification = getRoleReverificationPreset(role);
  if (!auth.has({ reverification })) {
    return res.status(403).json(reverificationError(reverification));
  }

  next();
}

export function requireReverification(req, res, next) {
  if (isLegacyPasswordAuthEnabled()) {
    next();
    return;
  }

  const clerkAuth = getAuth(req, { acceptsToken: "session_token" });
  if (!clerkAuth.isAuthenticated) {
    throw new AppError("Authentication is required.", 401);
  }

  return enforceRoleReverification(
    clerkAuth,
    req.auth.role,
    res,
    next,
  );
}

export function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!allowedRoles.includes(req.auth.role)) {
      throw new AppError("You do not have permission to access this page.", 403);
    }

    next();
  };
}

export function authorizePermission(permissionCode) {
  return async (req, _res, next) => {
    const granted = await prisma.rolePermission.findFirst({
      where: {
        role: {
          code: req.auth.role,
          isActive: true,
        },
        permission: {
          code: permissionCode,
        },
      },
      select: { roleId: true },
    });

    if (!granted) {
      throw new AppError(
        "Your role does not have permission to perform this action.",
        403,
      );
    }

    next();
  };
}

export async function requireCompletePatientProfile(req, _res, next) {
  if (req.auth.role !== "PATIENT") {
    next();
    return;
  }

  const patient = await prisma.patient.findUnique({
    where: { userId: req.auth.userId },
    select: { id: true },
  });

  if (!patient) {
    throw new AppError("Complete your patient profile before continuing.", 403);
  }

  next();
}
```

### Multi-Factor Authentication Policy

The single definition of who must hold a verified second factor, shared by the HTTP middleware and the realtime gateway.

`server/src/security/mfaPolicy.js` lines 1-21

```js
export function requiresPersonnelMfa(role) {
  return role !== "PATIENT";
}

export function hasVerifiedSecondFactor(auth) {
  const secondFactorAge = auth?.factorVerificationAge?.[1];
  return Number.isFinite(secondFactorAge) && secondFactorAge >= 0;
}

export function getRoleMfaState({ auth, role, totpEnabled = false }) {
  const required = requiresPersonnelMfa(role);
  const sessionVerified = hasVerifiedSecondFactor(auth);
  const enrolled = Boolean(totpEnabled);

  return {
    required,
    enrolled,
    sessionVerified,
    accessBlocked: required && (!enrolled || !sessionVerified),
  };
}
```

## Maintenance Module

### Read Managed Users

Administrator user directory with role, status, and name search across every role profile.

`server/src/services/adminService.js` lines 198-266

```js
export async function listManagedUsers(query) {
  const search = query.search?.trim();
  const users = await prisma.user.findMany({
    where: {
      role: query.role ? { code: query.role } : undefined,
      status: query.status || undefined,
      OR: search
        ? [
            { email: { contains: search, mode: "insensitive" } },
            {
              patient: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              doctor: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              doctorSecretary: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              opdStaff: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
            {
              administrator: {
                is: {
                  OR: [
                    { firstName: { contains: search, mode: "insensitive" } },
                    { lastName: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            },
          ]
        : undefined,
    },
    include: userInclude,
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return users.map(serializeManagedUser);
}
```

### Create Managed User

Creates a personnel account, links or invites the matching Clerk identity, and rolls the local row back if Clerk refuses.

`server/src/services/adminService.js` lines 341-489

```js
export async function createManagedUser(
  actor,
  input,
  clientOrigin = env.CLIENT_URL,
) {
  const useLegacyPassword = isLegacyPasswordAuthEnabled();

  if (useLegacyPassword && !input.password) {
    throw new AppError("A temporary password is required in test mode.", 400);
  }

  if (!useLegacyPassword && !clerkEnv.isConfigured) {
    throw new AppError(
      "Clerk must be configured before personnel accounts can be created.",
      503,
    );
  }

  const role = await prisma.role.findUnique({
    where: { code: input.role },
  });

  if (!role?.isActive) {
    throw new AppError("The selected role is not available.", 409);
  }

  if (input.role === "DOCTOR_SECRETARY") {
    const doctor = await prisma.doctor.findFirst({
      where: {
        id: input.assignedDoctorId,
        user: { status: "ACTIVE" },
      },
      select: { id: true },
    });

    if (!doctor) {
      throw new AppError("Select an active doctor for this secretary.", 400);
    }
  }

  const passwordHash = useLegacyPassword ? await hash(input.password, 12) : null;
  let user;

  try {
    const createdUser = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        roleId: role.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        ...profileCreateData(input),
      },
    });
    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userInclude,
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "The email, contact number, employee number, or license number is already in use.",
        409,
      );
    }
    throw error;
  }

  let invitationSent = false;
  if (!useLegacyPassword) {
    try {
      const clerkUsers = await clerkClient.users.getUserList({
        emailAddress: [input.email],
        limit: 2,
      });
      const existingClerkUser = clerkUsers.data.find((candidate) =>
        candidate.emailAddresses.some(
          (address) =>
            address.emailAddress.trim().toLowerCase() === input.email,
        ),
      );

      if (existingClerkUser) {
        const verifiedEmail = existingClerkUser.emailAddresses.find(
          (address) =>
            address.emailAddress.trim().toLowerCase() === input.email &&
            address.verification?.status === "verified",
        );
        if (!verifiedEmail) {
          throw new AppError(
            "This email already exists in Clerk but is not verified. Ask the user to verify it before creating the personnel account.",
            409,
          );
        }

        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            firebaseUid: `${clerkIdentityPrefix}${existingClerkUser.id}`,
            emailVerifiedAt: new Date(),
          },
          include: userInclude,
        });
      } else {
        await clerkClient.invitations.createInvitation({
          emailAddress: input.email,
          notify: true,
          expiresInDays: 7,
          /* Built from the request, not CLIENT_URL: this link is emailed and
             has to still work days later. CLIENT_URL is a snapshot the tunnel
             script rewrites, so an invitation sent while it held a tunnel
             hostname pointed at a host that stopped resolving the moment that
             tunnel went down. */
          redirectUrl: new URL(
            "/signup",
            clientOrigin || env.CLIENT_URL,
          ).toString(),
          publicMetadata: { eopdRole: input.role },
        });
        invitationSent = true;
      }
    } catch (error) {
      await prisma.user.delete({ where: { id: user.id } }).catch(() => {});

      if (error instanceof AppError) {
        throw error;
      }

      throw new AppError(
        "Clerk could not create or link this personnel account. No local account was kept.",
        502,
      );
    }
  }

  const serialized = {
    ...serializeManagedUser(user),
    invitationSent,
  };
  await writeAuditTrail({
    ...actor,
    action: "USER_CREATED",
    entityType: "USER",
    entityId: user.id,
    newValues: serialized,
  });

  return serialized;
}
```

### Update Managed User Status

Status changes, with the guards that stop an administrator locking themselves out or leaving the hospital with no active administrator.

`server/src/services/adminService.js` lines 491-556

```js
export async function updateManagedUserStatus(actor, userId, status) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot change your own account status.", 409);
  }

  const existing = await prisma.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });

  if (!existing) {
    throw new AppError("User account not found.", 404);
  }
  if (existing.status === "ARCHIVED") {
    throw new AppError("An archived account cannot be changed here.", 409);
  }

  if (
    existing.role.code === "ADMIN" &&
    existing.status === "ACTIVE" &&
    status !== "ACTIVE"
  ) {
    const activeAdministrators = await prisma.user.count({
      where: {
        role: { code: "ADMIN" },
        status: "ACTIVE",
        deletedAt: null,
      },
    });

    if (activeAdministrators <= 1) {
      throw new AppError(
        "At least one administrator account must remain active.",
        409,
      );
    }
  }

  if (existing.status !== status) {
    await prisma.user.update({
      where: { id: userId },
      data: { status },
    });
    if (status !== "ACTIVE") {
      await prisma.userSession.deleteMany({ where: { userId } });
    }
  }

  const updated = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: userInclude,
  });

  if (existing.status !== status) {
    await writeAuditTrail({
      ...actor,
      action: "USER_STATUS_CHANGED",
      entityType: "USER",
      entityId: userId,
      oldValues: { status: existing.status },
      newValues: { status },
    });
  }

  return serializeManagedUser(updated);
}
```

### Archive User

Archiving replaces deletion: the account is retired, its sessions are revoked, and a restorable snapshot is written in the same transaction.

`server/src/services/adminService.js` lines 955-1036

```js
export async function archiveUser(actor, userId, reason) {
  if (actor.actorUserId === userId) {
    throw new AppError("You cannot archive your own account.", 409);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });
  if (!user) {
    throw new AppError("User account not found.", 404);
  }
  if (user.status === "ARCHIVED") {
    throw new AppError("This user is already archived.", 409);
  }

  if (user.role.code === "ADMIN" && user.status === "ACTIVE") {
    const activeAdministrators = await prisma.user.count({
      where: {
        role: { code: "ADMIN" },
        status: "ACTIVE",
        deletedAt: null,
      },
    });
    if (activeAdministrators <= 1) {
      throw new AppError(
        "At least one administrator account must remain active.",
        409,
      );
    }
  }

  const snapshot = serializeManagedUser(user);
  const archive = await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: userId },
      data: {
        status: "ARCHIVED",
        deletedAt: new Date(),
      },
    });
    await transaction.userSession.deleteMany({ where: { userId } });
    const savedArchive = await transaction.archive.upsert({
      where: {
        entityType_entityId: {
          entityType: "USER",
          entityId: userId,
        },
      },
      update: {
        snapshot,
        reason,
        archivedById: actor.actorUserId,
        archivedAt: new Date(),
        restoredById: null,
        restoredAt: null,
      },
      create: {
        entityType: "USER",
        entityId: userId,
        snapshot,
        reason,
        archivedById: actor.actorUserId,
      },
    });
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "USER_ARCHIVED",
      entityType: "USER",
      entityId: userId,
      oldValues: { status: user.status },
      newValues: { status: "ARCHIVED", reason },
    });
    return savedArchive;
  });

  return {
    id: archive.id,
    user: snapshot,
  };
}
```

### Read Service Price Rules

Centralized price rules, which supply the fixed consultation fee used by billing.

`server/src/services/adminService.js` lines 825-835

```js
export async function listServicePriceRules() {
  const rules = await prisma.servicePriceRule.findMany({
    orderBy: [
      { isActive: "desc" },
      { name: "asc" },
    ],
    take: 300,
  });

  return rules.map(serializeServicePriceRule);
}
```

### Create Service Price Rule

`server/src/services/adminService.js` lines 837-869

```js
export async function createServicePriceRule(actor, input) {
  let rule;

  try {
    rule = await prisma.servicePriceRule.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description || null,
        amount: input.amount,
        isActive: input.isActive,
        createdById: actor.actorUserId,
        updatedById: actor.actorUserId,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("That service price code is already in use.", 409);
    }
    throw error;
  }

  const serialized = serializeServicePriceRule(rule);
  await writeAuditTrail({
    ...actor,
    action: "SERVICE_PRICE_RULE_CREATED",
    entityType: "SERVICE_PRICE_RULE",
    entityId: rule.id,
    newValues: serialized,
  });

  return serialized;
}
```

### Update Service Price Rule

`server/src/services/adminService.js` lines 871-917

```js
export async function updateServicePriceRule(actor, ruleId, input) {
  const existing = await prisma.servicePriceRule.findUnique({
    where: { id: ruleId },
  });

  if (!existing) {
    throw new AppError("Service price rule not found.", 404);
  }

  const data = {
    updatedById: actor.actorUserId,
  };

  for (const field of ["code", "name", "amount", "isActive"]) {
    if (input[field] !== undefined) {
      data[field] = input[field];
    }
  }

  if (input.description !== undefined) {
    data.description = input.description || null;
  }
  let updated;
  try {
    updated = await prisma.servicePriceRule.update({
      where: { id: ruleId },
      data,
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("That service price code is already in use.", 409);
    }
    throw error;
  }

  const serialized = serializeServicePriceRule(updated);
  await writeAuditTrail({
    ...actor,
    action: "SERVICE_PRICE_RULE_UPDATED",
    entityType: "SERVICE_PRICE_RULE",
    entityId: ruleId,
    oldValues: serializeServicePriceRule(existing),
    newValues: serialized,
  });

  return serialized;
}
```

## Major Process

### Book Patient Appointment

The booking path is resolved from the doctor's weekly windows for that date, then the whole booking is revalidated inside a serializable transaction. A same-day clinic-list booking is confirmed and queued at once; an appointment request stays pending for the secretary.

`server/src/services/appointmentService.js` lines 26-65

```js
/* Which paths a doctor offers on one date, from that date's weekly windows.
 *
 * getDoctorAvailability already reports the date's methods, so this stays a
 * single source of truth rather than a second copy of the window rules. */
async function getDateMethods(doctorId, dateString) {
  const availability = await getDoctorAvailability(doctorId, dateString);
  return availability.methods ?? [];
}

/* Resolves the booking path when the patient did not name one. A date offering
 * exactly one method needs no choice; a date offering both does. */
function resolveBookingPath(requestedPath, methods) {
  if (requestedPath) {
    if (!methods.includes(requestedPath)) {
      throw new AppError(
        requestedPath === "SCHEDULE"
          ? "This doctor does not accept clinic-list bookings on this date."
          : "The doctor does not accept appointment requests on this date.",
        409,
      );
    }
    return requestedPath;
  }

  if (methods.length === 0) {
    throw new AppError(
      "This doctor is not accepting bookings on this date.",
      409,
    );
  }

  if (methods.length > 1) {
    throw new AppError(
      "Choose whether to join the clinic list or request an appointment time.",
      400,
    );
  }

  return methods[0];
}
```

`server/src/services/appointmentService.js` lines 125-431

```js
export async function bookPatientAppointment(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentDate = toDatabaseDate(input.appointmentDate);

  if (input.appointmentDate < getBusinessDateText()) {
    throw new AppError("Appointments cannot be booked in the past.", 400);
  }

  const doctor = await prisma.doctor.findFirst({
    where: {
      id: input.doctorId,
      isAcceptingAppointments: true,
      user: { status: "ACTIVE" },
    },
  });
  if (!doctor) {
    throw new AppError("This doctor is not accepting appointments.", 404);
  }

  const bookingPath = resolveBookingPath(
    input.bookingPath,
    await getDateMethods(input.doctorId, input.appointmentDate),
  );
  const joinsClinicQueueImmediately = bookingPath === "SCHEDULE";

  if (
    bookingPath === "SCHEDULE" &&
    input.appointmentDate !== getBusinessDateText()
  ) {
    throw new AppError(
      "Patient booking opens on the clinic day only.",
      409,
    );
  }

  const slot =
    bookingPath === "SCHEDULE"
      ? await getDoctorAvailability(input.doctorId, input.appointmentDate).then(
          (availability) => {
            const availableSlot = availability.slots[0];

            if (!availableSlot) {
              throw new AppError(
                availability.bookingStatus === "NOT_OPEN"
                  ? `Patient booking opens at ${availability.bookingOpensAt}.`
                  : "Today's clinic list is already full or unavailable.",
                409,
              );
            }

            return availableSlot;
          },
        )
      : input.startTime
        ? { scheduleId: null, startTime: input.startTime }
        : (() => {
            throw new AppError("Select a preferred appointment time.", 400);
          })();

  if (
    bookingPath === "APPOINTMENT" &&
    input.appointmentDate === getBusinessDateText() &&
    input.startTime <= getBusinessTimeText()
  ) {
    throw new AppError("Select a future appointment time.", 400);
  }

  try {
    let appointmentId;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        appointmentId = await prisma.$transaction(
          async (transaction) => {
            if (input.appointmentDate < getBusinessDateText()) {
              throw new AppError("Appointments cannot be booked in the past.", 400);
            }
            if (
              bookingPath === "SCHEDULE" &&
              input.appointmentDate !== getBusinessDateText()
            ) {
              throw new AppError("Patient booking opens on the clinic day only.", 409);
            }
            let bookingSlot = slot;
            if (bookingPath === "APPOINTMENT") {
              if (
                input.appointmentDate === getBusinessDateText() &&
                input.startTime <= getBusinessTimeText()
              ) {
                throw new AppError("Select a future appointment time.", 400);
              }
              const windows = await getDoctorAppointmentWindows(
                input.doctorId,
                input.appointmentDate,
                transaction,
              );
              const fullSlot = windows
                .map((window) => fullAppointmentSlot(window, input.startTime))
                .find(Boolean);
              if (!fullSlot) {
                if (
                  windows.length > 0 &&
                  !windows.some(
                    (window) =>
                      input.startTime >= window.startTime &&
                      input.startTime < window.endTime,
                  )
                ) {
                  const offered = windows
                    .map((window) => `${window.startTime} to ${window.endTime}`)
                    .join(", ");
                  throw new AppError(
                    `Select a time inside the appointment hours for this date (${offered}).`,
                    409,
                  );
                }
                throw new AppError(
                  "Select a complete appointment time aligned with the doctor's schedule.",
                  409,
                );
              }
              bookingSlot = { scheduleId: null, ...fullSlot };
            }
            if (bookingPath === "SCHEDULE") {
              const existingScheduleBooking =
                await transaction.appointment.findFirst({
                  where: {
                    patientId: patient.id,
                    doctorId: input.doctorId,
                    appointmentDate,
                    status: {
                      notIn: [
                        "CANCELLED",
                        "NO_SHOW",
                        "REJECTED",
                        "EXPIRED",
                      ],
                    },
                  },
                  select: { id: true },
                });

              if (existingScheduleBooking) {
                throw new AppError(
                  "You already joined this doctor's clinic list for today.",
                  409,
                );
              }
            }

            const schedule = bookingSlot.scheduleId
              ? await transaction.doctorSchedule.findFirst({
                  where: {
                    id: bookingSlot.scheduleId,
                    doctorId: input.doctorId,
                    isActive: true,
                  },
                  select: { maxPatients: true },
                })
              : null;
            if (bookingSlot.scheduleId && !schedule) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const unavailablePeriods =
              await transaction.scheduleException.count({
                where: {
                  doctorId: input.doctorId,
                  exceptionDate: appointmentDate,
                  type: "UNAVAILABLE",
                  OR: [
                    { startTime: null, endTime: null },
                    {
                      startTime: { lt: bookingSlot.endTime },
                      endTime: { gt: bookingSlot.startTime },
                    },
                  ],
                },
              });
            if (unavailablePeriods > 0) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const bookedCount = await transaction.appointment.count({
              where: {
                doctorId: input.doctorId,
                appointmentDate,
                ...(bookingPath === "APPOINTMENT"
                  ? {
                      startTime: { lt: bookingSlot.endTime },
                      endTime: { gt: bookingSlot.startTime },
                    }
                  : { startTime: bookingSlot.startTime }),
                status: {
                  notIn: terminalAppointmentStatuses,
                },
              },
            });
            if (bookedCount >= (bookingPath === "APPOINTMENT" ? 1 : (schedule?.maxPatients ?? 1))) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            // Lock the patient before creating work that would make an archive
            // stale. If an archive won first, restore it in this transaction.
            await restorePatient({ actorUserId: userId }, patient.id, {
              automatic: true,
              database: transaction,
              missingIsError: false,
            });

            const createdAppointment = await transaction.appointment.create({
              data: {
                patientId: patient.id,
                doctorId: input.doctorId,
                scheduleId: bookingSlot.scheduleId,
                appointmentDate,
                startTime: bookingSlot.startTime,
                endTime: bookingSlot.endTime,
                reasonForVisit: input.reasonForVisit,
                source: "ONLINE",
                bookingPath,
                status: joinsClinicQueueImmediately ? "CONFIRMED" : "PENDING",
                bookedById: userId,
                confirmedAt: joinsClinicQueueImmediately ? new Date() : null,
              },
            });

            if (joinsClinicQueueImmediately) {
              const queue = await assignQueueEntry(
                transaction,
                userId,
                createdAppointment,
                null,
              );
              await transaction.auditTrail.create({
                data: {
                  actorUserId: userId,
                  action: "PATIENT_CLINIC_QUEUE_JOINED",
                  entityType: "QUEUE",
                  entityId: queue.id,
                  newValues: {
                    appointmentId: createdAppointment.id,
                    queueNumber: queue.queueNumber,
                    doctorId: createdAppointment.doctorId,
                  },
                },
              });
            } else {
              await transaction.notification.create({
                data: {
                  userId,
                  appointmentId: createdAppointment.id,
                  type: "APPOINTMENT_CONFIRMATION",
                  channel: "IN_APP",
                  status: "SENT",
                  title: "Appointment request received",
                  message: `Your appointment request for ${input.appointmentDate} at ${bookingSlot.startTime} has been received and is waiting for approval.`,
                  sentAt: new Date(),
                },
              });
            }

            return createdAppointment.id;
          },
          { isolationLevel: "Serializable" },
        );
        break;
      } catch (transactionError) {
        if (isSerializationConflict(transactionError) && attempt < 2) {
          continue;
        }
        throw transactionError;
      }
    }

    void triggerSmsDispatch();
    const appointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      include: { doctor: true, queue: true },
    });
    return serializeAppointment(appointment);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "You already have an appointment with this doctor at that time.",
        409,
      );
    }
    if (isSerializationConflict(error)) {
      throw new AppError(
        "The appointment list changed while booking. Please try again.",
        409,
      );
    }

    throw error;
  }
}
```

### Appointment Check-In

An approved appointment holds no queue entry until the patient's arrival is verified. Check-in is limited to thirty minutes before through fifteen minutes after the reserved start time, and the arrival and queue number are recorded as one transaction.

`server/src/services/appointmentCheckInService.js` lines 1-108

```js
import { AppError } from "../common/utils/AppError.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";
import { assignQueueEntry } from "./queueService.js";
import { restorePatient } from "./patientArchiveService.js";

export const APPOINTMENT_CHECK_IN_EARLY_MINUTES = 30;
export const APPOINTMENT_CHECK_IN_GRACE_MINUTES = 15;

function dateText(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

function timeToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(value) {
  const normalized = ((value % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(
    normalized % 60,
  ).padStart(2, "0")}`;
}

/**
 * Enforces the hospital-local arrival window for a reserved appointment.
 * Same-day clinic-list and already-recorded check-ins are recovery paths and
 * do not use the reserved-time window.
 */
export function assertAppointmentCanCheckIn(appointment, now = new Date()) {
  if (dateText(appointment.appointmentDate) !== getBusinessDateText(now)) {
    throw new AppError("Only today's appointments can be checked in.", 409);
  }

  if (
    appointment.bookingPath !== "APPOINTMENT" ||
    appointment.status === "CHECKED_IN"
  ) {
    return;
  }

  const currentMinutes = timeToMinutes(getBusinessTimeText(now));
  const startMinutes = timeToMinutes(appointment.startTime);
  const opensAt = startMinutes - APPOINTMENT_CHECK_IN_EARLY_MINUTES;
  const closesAt = startMinutes + APPOINTMENT_CHECK_IN_GRACE_MINUTES;

  if (currentMinutes < opensAt) {
    throw new AppError(
      `Check-in opens at ${minutesToTime(opensAt)}, 30 minutes before the appointment.`,
      409,
    );
  }

  if (currentMinutes > closesAt) {
    throw new AppError(
      "The 15-minute appointment check-in grace period has ended. Register the patient as a walk-in for the next available position.",
      409,
    );
  }
}

/** Records arrival and issues the queue number as one database transaction. */
export async function checkInAppointmentToQueue(
  transaction,
  actorUserId,
  appointment,
  now = new Date(),
) {
  if (!["CONFIRMED", "CHECKED_IN"].includes(appointment.status)) {
    throw new AppError("Only confirmed appointments can be checked in.", 409);
  }

  assertAppointmentCanCheckIn(appointment, now);
  await restorePatient({ actorUserId }, appointment.patientId, {
    automatic: true,
    database: transaction,
    missingIsError: false,
  });
  const checkedInAt = appointment.checkedInAt ?? now;
  const transition = await transaction.appointment.updateMany({
    where: {
      id: appointment.id,
      status: appointment.status,
      queue: { is: null },
    },
    data: {
      status: "CHECKED_IN",
      checkedInAt,
    },
  });

  if (transition.count !== 1) {
    throw new AppError(
      "This appointment changed while the patient was being checked in. Refresh the appointment list.",
      409,
    );
  }

  return assignQueueEntry(
    transaction,
    actorUserId,
    { ...appointment, status: "CHECKED_IN", checkedInAt },
    null,
  );
}
```

### Walk-In Patient Registration

The counter duplicate guard that replaced the contact-number unique index, the claimable patient shell it creates, and the same-day walk-in visit that follows.

`server/src/services/walkInService.js` lines 1-294

```js
import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { restorePatient } from "./patientArchiveService.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { assignQueueEntry } from "./queueService.js";
import { triggerSmsDispatch } from "./smsService.js";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../common/utils/phone.js";
import { flagSuspectedDuplicates } from "./patientMatchService.js";

/* Shared walk-in visit registration.
 *
 * OPD staff may create or select a patient. A doctor secretary reaches this
 * service only after selecting an existing patient; that boundary is enforced
 * by the secretary validator and service before this shared transaction runs.
 * Both roles then create a same-day WALK_IN appointment, assign a queue number,
 * optionally raise a priority claim, and notify.
 *
 * `doctorId` is a NAMED PARAMETER, never a property of `input`. That is
 * deliberate: OPD staff choose any doctor, while a secretary is locked to the
 * one they are assigned. Keeping the doctor out of the caller-supplied object
 * means a caller cannot accidentally let a client pick it -- reintroducing
 * that hole would take an actual code change, not an omission.
 */
/* Same strong-match rule the online claim flow uses, minus the claimable-shell
   restriction. `findClaimCandidates` is not reused directly because it only
   ever returns unclaimed shells, and the record a clerk is about to duplicate
   is just as likely to belong to a patient who already signed up. */
async function findWalkInDuplicateCandidates(transaction, input) {
  const normalized = normalizeContactNumber(input.contactNumber);
  const clauses = [
    ...(normalized ? [{ contactNumberNormalized: normalized }] : []),
    {
      AND: [
        { firstName: { equals: input.firstName.trim(), mode: "insensitive" } },
        { lastName: { equals: input.lastName.trim(), mode: "insensitive" } },
        { dateOfBirth: toDatabaseDate(input.dateOfBirth) },
      ],
    },
  ];

  return transaction.patient.findMany({
    where: { user: { role: { code: "PATIENT" }, deletedAt: null }, OR: clauses },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      suffix: true,
      contactNumber: true,
      dateOfBirth: true,
      user: { select: { firebaseUid: true } },
      appointments: {
        select: { appointmentDate: true },
        orderBy: { appointmentDate: "desc" },
        take: 1,
      },
    },
    take: 5,
  });
}

/* What the clerk needs to tell two people apart with one of them standing in
   front of them. Fuller than the mask a patient sees, because this is a
   decision about a record they are about to duplicate, not a disclosure to a
   stranger. */
function maskForCounter(patient) {
  return {
    patientId: patient.id,
    name: [patient.firstName, patient.middleName, patient.lastName, patient.suffix]
      .filter(Boolean)
      .join(" "),
    dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
    contactNumberSuffix: patient.contactNumber.slice(-4),
    lastVisitDate:
      patient.appointments[0]?.appointmentDate.toISOString().slice(0, 10) ?? null,
    isLinkedOnline: Boolean(patient.user.firebaseUid),
  };
}

export async function createWalkInPatient(
  transaction,
  input,
  { confirmedNewPerson = false, actorUserId = null } = {},
) {
  const patientRole = await transaction.role.findUnique({
    where: { code: "PATIENT" },
  });
  if (!patientRole) {
    throw new AppError("Patient role is not configured.", 500);
  }

  /* This is the only thing standing between the counter and a duplicate record.
     The contact-number unique index used to catch some of these, but it also
     stopped a parent registering a second child on one mobile number, so it is
     gone. Matching on name and date of birth as well as the number catches more
     than the constraint ever did -- and, unlike a constraint, it can be
     overridden by a clerk who can see that these really are two people.

     Deliberately not restricted to claimable shells: duplicating a patient who
     already banks online is just as wrong. */
  const candidates = await findWalkInDuplicateCandidates(transaction, input);

  if (candidates.length > 0 && !confirmedNewPerson) {
    throw new AppError(
      "A patient with matching details is already registered. Select the existing record, or confirm this is a different person.",
      409,
      {
        code: "WALK_IN_DUPLICATE_CANDIDATES",
        candidates: candidates.map(maskForCounter),
      },
    );
  }

  const localId = crypto.randomUUID();
  try {
    const user = await transaction.user.create({
      data: {
        email: `walkin.${localId}@local.eopd`,
        roleId: patientRole.id,
        /* Marks the row as a claimable shell. Until a verified patient is
           linked to it, nobody can sign into it: there is no identity and no
           password, and the email above is a placeholder that reaches no
           mailbox. */
        accountOrigin: "STAFF_REGISTERED",
        termsAcceptedAt: new Date(),
        termsVersion: "staff-registration-1.0",
        patient: {
          create: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            ...patientContactFields(input.contactNumber),
            gender: input.gender || null,
            addressLine: input.addressLine,
            city: input.city || null,
            province: input.province || null,
            postalCode: input.postalCode || null,
            dateOfBirth: toDatabaseDate(input.dateOfBirth),
          },
        },
      },
    });
    const patient = await transaction.patient.findUniqueOrThrow({
      where: { userId: user.id },
    });

    /* An override is the one case where the system is told to create something
       it believes is a duplicate. If that judgement turns out to be wrong,
       whoever reconciles the two records needs to know it was a decision rather
       than an accident, and who made it. */
    if (candidates.length > 0) {
      // Written on the transaction, not through writeAuditTrail: that helper
      // holds the top-level client, so a later failure in this registration
      // would leave the row pointing at a patient that was rolled back.
      await transaction.auditTrail.create({
        data: {
          actorUserId,
          action: "WALK_IN_DUPLICATE_OVERRIDDEN",
          entityType: "PATIENT",
          entityId: patient.id,
          newValues: {
            candidatePatientIds: candidates.map((candidate) => candidate.id),
          },
        },
      });

      await flagSuspectedDuplicates(
        { actorUserId },
        {
          patientId: patient.id,
          suspects: candidates,
          source: "WALK_IN_OVERRIDE",
        },
        transaction,
      );
    }

    return patient;
  } catch (error) {
    if (error.code === "P2002") {
      // The contact-number index is gone, so the only unique column left on
      // this path is the synthetic email, which is generated per registration.
      throw new AppError(
        "The patient record could not be created because it conflicts with an existing account. Search for the existing patient instead.",
        409,
      );
    }
    throw error;
  }
}

export async function registerWalkInVisit({
  actorUserId,
  doctorId,
  auditAction,
  input,
}) {
  if (input.appointmentDate !== getBusinessDateText()) {
    throw new AppError("Walk-in visits must use today's date.", 400);
  }

  const appointmentDate = toDatabaseDate(input.appointmentDate);

  /* Also the only guard against a deactivated assigned doctor: the secretary
     resolver checks the secretary's own isActive flag but never the doctor's
     account status. */
  const doctor = await prisma.doctor.findFirst({
    where: { id: doctorId, user: { status: "ACTIVE" } },
  });
  if (!doctor) {
    throw new AppError("Selected doctor is unavailable.", 404);
  }

  const result = await prisma.$transaction(async (transaction) => {
    const patient = input.existingPatientId
      ? await transaction.patient.findUnique({
          where: { id: input.existingPatientId },
        })
      : await createWalkInPatient(transaction, input.newPatient, {
          confirmedNewPerson: input.confirmedNewPerson,
          actorUserId,
        });
    if (!patient) {
      throw new AppError("Patient not found.", 404);
    }

    await restorePatient({ actorUserId }, patient.id, {
      automatic: true,
      database: transaction,
      missingIsError: false,
    });

    let appointment;
    try {
      appointment = await transaction.appointment.create({
        data: {
          patientId: patient.id,
          doctorId: doctor.id,
          appointmentDate,
          startTime: input.startTime,
          endTime: input.endTime,
          reasonForVisit: input.reasonForVisit || null,
          source: "WALK_IN",
          status: "CHECKED_IN",
          bookedById: actorUserId,
          checkedInAt: new Date(),
        },
      });
    } catch (error) {
      if (error.code === "P2002") {
        throw new AppError(
          "This patient already has a visit with the doctor at that time.",
          409,
        );
      }
      throw error;
    }

    const queue = await assignQueueEntry(
      transaction,
      actorUserId,
      appointment,
      input.priorityCategory || null,
    );
    return {
      appointmentId: appointment.id,
      queueNumber: queue.queueNumber,
      patientSource: input.existingPatientId ? "EXISTING" : "NEW",
    };
  });
  void triggerSmsDispatch();

  await prisma.auditTrail.create({
    data: {
      actorUserId,
      action: auditAction,
      entityType: "APPOINTMENT",
      entityId: result.appointmentId,
      // doctorId is recorded so the scoping is provable from the log alone.
      newValues: { ...result, doctorId: doctor.id },
    },
  });

  return {
    appointmentId: result.appointmentId,
    queueNumber: result.queueNumber,
  };
}
```

### Create Draft Consultation Bill

Completing a consultation creates a secretary-only draft bill from the active consultation price rule. It is not visible to the patient until the secretary posts the final charge.

`server/src/services/consultationBillingService.js` lines 1-84

```js
const consultationPriceRuleCodes = {
  APPOINTMENT: "OPD_CONSULTATION",
  SCHEDULE: "OPD_SCHEDULE_CONSULTATION",
};

export async function ensureConsultationCharge(
  transaction,
  userId,
  appointmentId,
) {
  const appointment = await transaction.appointment.findUnique({
    where: { id: appointmentId },
    select: {
      id: true,
      bookingPath: true,
      status: true,
      paymentRecord: { select: { id: true } },
      patient: { select: { userId: true } },
    },
  });

  if (
    !appointment ||
    appointment.status !== "COMPLETED" ||
    appointment.paymentRecord
  ) {
    return null;
  }

  const priceRuleCode =
    consultationPriceRuleCodes[appointment.bookingPath] ??
    consultationPriceRuleCodes.APPOINTMENT;
  const priceRule = await transaction.servicePriceRule.findFirst({
    where: {
      code: priceRuleCode,
      isActive: true,
    },
  });

  if (!priceRule) {
    return null;
  }

  const payment = await transaction.paymentRecord.create({
    data: {
      appointmentId: appointment.id,
      servicePriceRuleId: priceRule.id,
      subtotal: priceRule.amount,
      totalDiscount: 0,
      amountDue: priceRule.amount,
      amountPaid: 0,
      method: "CASH",
      paymentProvider: null,
      externalReference: null,
      paidAt: null,
      recordedById: null,
      isPosted: false,
      status: "UNPAID",
      lineItems: {
        create: {
          label: priceRule.name,
          amount: priceRule.amount,
          sortOrder: 0,
        },
      },
    },
  });

  await transaction.notification.create({
    data: {
      userId: appointment.patient.userId,
      appointmentId: appointment.id,
      type: "APPOINTMENT_UPDATED",
      channel: "IN_APP",
      status: "SENT",
      title: "Consultation billing review",
      message:
        "Your consultation is completed. The secretary is reviewing the final bill before payment.",
      sentAt: new Date(),
    },
  });

  return payment;
}
```

### Record Clinic Payment

The secretary posts the final bill and, when money changes hands at the clinic, records it. A fully paid secretary-recorded payment is verified on the spot; any active online checkout or QR intent is cancelled before the bill can change.

`server/src/services/staffOperationsService.js` lines 508-725

```js
export async function recordSecretaryPayment(userId, appointmentId, input) {
  const secretary = await getActiveSecretaryForUser(userId);
  const appointment = await prisma.appointment.findFirst({
    where: {
      id: appointmentId,
      doctorId: secretary.assignedDoctorId,
    },
    include: { patient: true },
  });

  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }
  if (appointment.status === "CANCELLED") {
    throw new AppError("A cancelled appointment cannot be billed.", 409);
  }
  if (appointment.status !== "COMPLETED") {
    throw new AppError(
      "Record the consultation charge after the appointment is completed.",
      409,
    );
  }
  const existing = await prisma.paymentRecord.findUnique({
    where: { appointmentId },
  });
  if (existing?.status === "VERIFIED") {
    throw new AppError("A verified payment cannot be edited.", 409);
  }
  if (existing?.status === "PENDING_VERIFICATION") {
    throw new AppError(
      "A payment pending verification cannot be edited.",
      409,
    );
  }

  const billing = await resolveBillingInput(input);
  const amountDue = billing.amountDue;
  const fullyDiscounted = billing.subtotal > 0 && amountDue === 0;
  if (fullyDiscounted && input.amountPaid > 0) {
    throw new AppError("A fully discounted bill cannot record received payment.", 400);
  }
  if (input.amountPaid > 0 && input.amountPaid < amountDue) {
    throw new AppError("Onsite payments must cover the full amount due.", 400);
  }

  const onsitePaymentSubmitted = input.amountPaid > 0;
  const onsitePaymentRecordedAt = onsitePaymentSubmitted ? new Date() : null;
  const status = onsitePaymentSubmitted || fullyDiscounted ? "VERIFIED" : "UNPAID";
  const verifiedAt = status === "VERIFIED" ? new Date() : null;

  if (existing?.paymongoQrGeneratedAt) {
    await cancelPayMongoPaymentQr(
      userId,
      existing.id,
      onsitePaymentSubmitted
        ? "Clinic-received payment recorded"
        : "Posted bill changed",
    );
  }
  if (existing?.paymongoCheckoutSessionId) {
    await expirePayMongoCheckoutBeforeChange(
      userId,
      existing.id,
      onsitePaymentSubmitted ? "Clinic-received payment recorded" : "Posted bill changed",
    );
  }

  let paymentId;
  try {
    paymentId = await prisma.$transaction(async (transaction) => {
      if (status === "UNPAID") {
        await restorePatient({ actorUserId: userId }, appointment.patientId, {
          automatic: true,
          database: transaction,
          missingIsError: false,
        });
      }
      if (existing) {
        await transaction.$queryRaw`
          SELECT "id" FROM "Payment" WHERE "id" = ${existing.id}::uuid FOR UPDATE
        `;
      }
      const current = await transaction.paymentRecord.findUnique({
        where: { appointmentId },
      });
      if (["VERIFIED", "PENDING_VERIFICATION"].includes(current?.status)) {
        throw new AppError("This payment changed while the bill was being posted. Refresh the payment list.", 409);
      }
      if (current?.gatewayOperationToken) {
        throw new AppError("An online payment change is in progress. Retry after it is resolved.", 409);
      }
      if (current && await transaction.paymentCheckoutSession.count({
        where: { paymentId: current.id, reconciliationStatus: "PENDING" },
      }) > 0) {
        throw new AppError("A checkout payment needs secretary reconciliation before this bill can change.", 409);
      }
      if (await hasBlockingPayMongoCheckout(transaction, current) || hasUnresolvedPayMongoQr(current)) {
        throw new AppError("Resolve the active online payment before changing this bill.", 409);
      }
      const payment = await transaction.paymentRecord.upsert({
        where: { appointmentId },
        update: {
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          status,
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          billRevision: { increment: 1 },
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          rejectionReason: null,
          lineItems: {
            deleteMany: {},
            create: billing.lineItems,
          },
        },
        create: {
          appointmentId,
          servicePriceRuleId: billing.servicePriceRuleId,
          subtotal: billing.subtotal,
          totalDiscount: billing.totalDiscount,
          amountDue,
          amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
          method: fullyDiscounted ? "FULL_DISCOUNT" : onsitePaymentSubmitted ? input.method : "CASH",
          paymentProvider: onsitePaymentSubmitted
            ? input.paymentProvider || null
            : null,
          externalReference: onsitePaymentSubmitted
            ? input.externalReference || null
            : null,
          paymongoCheckoutSessionId: null,
          paymongoCheckoutUrl: null,
          paymongoPaymentId: null,
          paymongoPaymentIntentId: null,
          paymongoQrPaymentMethodId: null,
          paymongoStatus: null,
          paymongoWebhookEventId: null,
          paymongoCheckoutCreatedAt: null,
          paymongoQrGeneratedAt: null,
          paymongoQrExpiresAt: null,
          paidAt: onsitePaymentRecordedAt,
          onsitePaymentRequestedAt: null,
          recordedById: userId,
          isPosted: true,
          status,
          verifiedById: status === "VERIFIED" ? userId : null,
          verifiedAt,
          lineItems: {
            create: billing.lineItems,
          },
        },
      });
      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId,
          type: "APPOINTMENT_UPDATED",
          channel: "IN_APP",
          status: "SENT",
          title: fullyDiscounted
            ? "Bill settled by full discount"
            : onsitePaymentSubmitted ? "Onsite payment verified" : "Payment record updated",
          message: fullyDiscounted
            ? "Your bill was fully discounted. No payment was received or required."
            : onsitePaymentSubmitted
              ? `Your onsite payment of PHP ${Number(input.amountPaid).toFixed(2)} was recorded and verified.`
              : `Your current amount due is PHP ${amountDue.toFixed(2)}.`,
          sentAt: new Date(),
        },
      });
      await writeAudit(userId, fullyDiscounted ? "PAYMENT_FULL_DISCOUNT_SETTLED" : "PAYMENT_RECORDED", "PAYMENT", payment.id, {
        servicePriceRuleId: billing.servicePriceRuleId,
        amountDue,
        amountPaid: onsitePaymentSubmitted ? input.amountPaid : 0,
        lineItems: billing.lineItems,
        status,
        verifiedOnRecord: status === "VERIFIED",
      }, transaction);
      return payment.id;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That external payment reference is already recorded.",
        409,
      );
    }
    throw error;
  }

  const payment = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
    include: paymentInclude,
  });
  return serializePayment(payment);
}
```

### Verify Online Payment

PayMongo webhook handling: the signature is compared in constant time, the event is matched to one payment record, and a repeated event id is treated as a duplicate rather than a second payment.

`server/src/services/paymentService.js` lines 115-155

```js
function parsePayMongoSignatureHeader(header) {
  return Object.fromEntries(
    String(header ?? "")
      .split(",")
      .map((part) => part.trim().split("="))
      .filter(([key, value]) => key && value),
  );
}

function verifyPayMongoWebhookSignature(rawBody, signatureHeader) {
  if (!payMongoEnv.hasWebhookSecret) {
    throw new AppError(
      "Payment webhook is not configured yet. Add the webhook secret first.",
      503,
    );
  }

  const signature = parsePayMongoSignatureHeader(signatureHeader);
  const timestamp = signature.t;
  const modeSignature = env.PAYMONGO_SECRET_KEY?.startsWith("sk_live")
    ? signature.li
    : signature.te;

  if (!timestamp || !modeSignature) {
    throw new AppError("Payment webhook signature is missing.", 401);
  }

  const expected = crypto
    .createHmac("sha256", env.PAYMONGO_WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(modeSignature);

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw new AppError("Payment webhook signature is invalid.", 401);
  }
}
```

`server/src/services/paymentService.js` lines 2203-2269

```js
export async function processPayMongoWebhook(rawBody, signatureHeader) {
  const rawText = Buffer.isBuffer(rawBody)
    ? rawBody.toString("utf8")
    : String(rawBody ?? "");
  verifyPayMongoWebhookSignature(rawText, signatureHeader);

  const payload = JSON.parse(rawText);
  const event = getPayMongoEvent(payload);

  const supportedEvents = new Set([
    "checkout_session.payment.paid",
    "payment.failed",
    "payment.paid",
    "qrph.expired",
  ]);
  if (!supportedEvents.has(event.eventType)) {
    return { processed: false, reason: "Unsupported payment event." };
  }

  const paymentRecordId = event.metadata.payment_record_id;
  if (
    !event.checkoutSessionId &&
    !event.paymentIntentId &&
    !event.resourceId &&
    !paymentRecordId
  ) {
    return { processed: false, reason: "Payment reference missing." };
  }

  const payment = await prisma.paymentRecord.findFirst({
    where: {
      OR: [
        event.checkoutSessionId
          ? { paymongoCheckoutSessionId: event.checkoutSessionId }
          : undefined,
        event.paymentIntentId
          ? { paymongoPaymentIntentId: event.paymentIntentId }
          : undefined,
        event.eventType === "qrph.expired" && event.resourceId
          ? { paymongoQrPaymentMethodId: event.resourceId }
          : undefined,
        paymentRecordId ? { id: paymentRecordId } : undefined,
      ].filter(Boolean),
    },
    include: payMongoPaymentInclude,
  });

  if (!payment) {
    return { processed: false, reason: "Payment record not found." };
  }

  if (payment.paymongoWebhookEventId === event.eventId) {
    return { processed: true, paymentId: payment.id, duplicate: true };
  }

  if (event.eventType === "payment.failed") {
    const processed = await markPayMongoQrUnavailable(payment, "failed", event);
    return { processed, paymentId: payment.id };
  }

  if (event.eventType === "qrph.expired") {
    const processed = await markPayMongoQrUnavailable(payment, "expired", event);
    return { processed, paymentId: payment.id };
  }

  return applyPayMongoPayment(payment, event, "PAYMONGO_WEBHOOK_PROCESSED");
}
```

## Queue Management

### Queue Serving Order

The single definition of serving order, shared by the secretary board, the patient's people-ahead count, the staff queue view, and the third-in-line alert. Booked patients hold their time, same-day schedule patients fill the gaps, and an approved priority claim takes every third position instead of the front of the line.

`server/src/services/queueOrderService.js` lines 1-152

```js
/* Single source of truth for queue serving order.
 *
 * This rule used to live in four places -- the secretary board, the patient's
 * people-ahead count, the third-in-line SMS, and the OPD staff queue view --
 * and they had already drifted apart: the staff view ignored queue status
 * entirely, so it showed a different order than the board. proposed-project.md
 * requires the third-in-line SMS to fire on the same order the board shows, so
 * the rule belongs in exactly one function that all four call.
 *
 * Pure functions over already-fetched rows. No Prisma import, so the ordering
 * stays cheap to unit-test without a database.
 */

export const QUEUE_LANES = {
  SCHEDULE: "SCHEDULE",
  APPOINTMENT: "APPOINTMENT",
};

const activeStatusRank = { SERVING: 0, CALLED: 1 };
const WAITING = "WAITING";

// Every third slot of the by-schedule lane belongs to a verified priority
// patient. Priority no longer clears the whole line ahead of it: it interleaves,
// so regular patients keep moving even when several claims are approved.
const PRIORITY_SLOT_INTERVAL = 3;

/* A counter walk-in is first-come by definition, whatever bookingPath says.
 * walkInService never sets bookingPath, so walk-ins carry the schema default of
 * APPOINTMENT. That column also picks the consultation price rule, so it is not
 * safe to rewrite -- the lane is derived here instead. */
export function queueLaneOf(appointment) {
  if (!appointment) {
    return QUEUE_LANES.SCHEDULE;
  }
  if (appointment.source === "WALK_IN") {
    return QUEUE_LANES.SCHEDULE;
  }
  return appointment.bookingPath === "SCHEDULE"
    ? QUEUE_LANES.SCHEDULE
    : QUEUE_LANES.APPOINTMENT;
}

function hasApprovedPriority(entry) {
  return entry.priorityRequest?.status === "APPROVED";
}

function startTimeOf(entry) {
  return entry.appointment?.startTime ?? "";
}

function byStartTimeThenNumber(left, right) {
  return (
    startTimeOf(left).localeCompare(startTimeOf(right)) ||
    left.queueNumber - right.queueNumber
  );
}

// regular 1, regular 2, priority 1, regular 3, regular 4, priority 2, ...
function interleavePriority(entries) {
  const priority = entries.filter(hasApprovedPriority);
  const regular = entries.filter((entry) => !hasApprovedPriority(entry));
  const ordered = [];

  while (priority.length > 0 || regular.length > 0) {
    const isPrioritySlot = (ordered.length + 1) % PRIORITY_SLOT_INTERVAL === 0;
    // On a priority slot with nobody to promote, fall through to the next
    // regular patient; once regulars run out, the rest of the priority entries
    // follow in order rather than leaving gaps.
    const takePriority = isPrioritySlot
      ? priority.length > 0
      : regular.length === 0;
    ordered.push(takePriority ? priority.shift() : regular.shift());
  }

  return ordered;
}

// Booked patients hold their slot; schedule patients fill the time around them.
function mergeLanes(appointmentLane, scheduleLane) {
  const merged = [];
  let appointmentIndex = 0;
  let scheduleIndex = 0;

  while (
    appointmentIndex < appointmentLane.length &&
    scheduleIndex < scheduleLane.length
  ) {
    // Ties go to the booked patient: they asked for this specific time.
    const scheduleGoesFirst =
      startTimeOf(scheduleLane[scheduleIndex]).localeCompare(
        startTimeOf(appointmentLane[appointmentIndex]),
      ) < 0;
    merged.push(
      scheduleGoesFirst
        ? scheduleLane[scheduleIndex++]
        : appointmentLane[appointmentIndex++],
    );
  }

  return [
    ...merged,
    ...appointmentLane.slice(appointmentIndex),
    ...scheduleLane.slice(scheduleIndex),
  ];
}

function withLane(entry, boardPosition) {
  return {
    ...entry,
    lane: queueLaneOf(entry.appointment),
    boardPosition,
  };
}

/* Returns every entry in serving order, each tagged with its lane and its
 * global boardPosition. Finished entries keep their place at the end and carry
 * a null position, because they are no longer in line. */
export function orderQueueBoard(entries) {
  const active = entries
    .filter((entry) => entry.status in activeStatusRank)
    .sort(
      (left, right) =>
        activeStatusRank[left.status] - activeStatusRank[right.status] ||
        left.queueNumber - right.queueNumber,
    );

  const waiting = entries.filter((entry) => entry.status === WAITING);

  const finished = entries
    .filter(
      (entry) => !(entry.status in activeStatusRank) && entry.status !== WAITING,
    )
    .sort((left, right) => left.queueNumber - right.queueNumber);

  const lane = (name) =>
    waiting
      .filter((entry) => queueLaneOf(entry.appointment) === name)
      .sort(byStartTimeThenNumber);

  const inLine = [
    ...active,
    ...mergeLanes(
      lane(QUEUE_LANES.APPOINTMENT),
      interleavePriority(lane(QUEUE_LANES.SCHEDULE)),
    ),
  ];

  return [
    ...inLine.map((entry, index) => withLane(entry, index + 1)),
    ...finished.map((entry) => withLane(entry, null)),
  ];
}
```

### Assign Queue Entry

Queue numbers increase atomically within one doctor and clinic date. A priority declaration becomes a pending claim for this visit, never a verified status.

`server/src/services/queueService.js` lines 21-138

```js
/**
 * Cancels an active queue entry and clears its serving indicator.
 * @param transaction - Active database transaction.
 * @param queue - Queue entry to cancel.
 * @returns Whether an active queue entry was cancelled.
 */
export async function cancelActiveQueueEntry(
  transaction,
  queue,
  { enqueueNearAlert = true } = {},
) {
  if (!queue || !activeQueueStatuses.includes(queue.status)) {
    return false;
  }

  await transaction.queue.update({
    where: { id: queue.id },
    data: { status: "CANCELLED" },
  });
  await transaction.queueSession.updateMany({
    where: {
      id: queue.queueSessionId,
      currentlyServingNumber: queue.queueNumber,
    },
    data: { currentlyServingNumber: null },
  });

  if (enqueueNearAlert) {
    await enqueueThirdInLineSms(transaction, queue.queueSessionId);
  }

  return true;
}

export async function assignQueueEntry(
  transaction,
  userId,
  appointment,
  priorityCategory,
) {
  let session = await transaction.queueSession.upsert({
    where: {
      doctorId_queueDate: {
        doctorId: appointment.doctorId,
        queueDate: appointment.appointmentDate,
      },
    },
    update: {},
    create: {
      doctorId: appointment.doctorId,
      queueDate: appointment.appointmentDate,
      openedById: userId,
    },
  });

  if (session.status !== "OPEN") {
    throw new AppError(
      `The doctor's queue is ${session.status.toLowerCase()} and cannot accept new entries.`,
      409,
    );
  }

  session = await transaction.queueSession.update({
    where: { id: session.id },
    data: { lastIssuedNumber: { increment: 1 } },
  });

  const queue = await transaction.queue.create({
    data: {
      queueSessionId: session.id,
      appointmentId: appointment.id,
      patientId: appointment.patientId,
      queueNumber: session.lastIssuedNumber,
      createdById: userId,
    },
  });

  await transaction.appointment.update({
    where: { id: appointment.id },
    data: {
      status: "IN_QUEUE",
      checkedInAt: appointment.checkedInAt ?? new Date(),
    },
  });

  const patient = await transaction.patient.findUniqueOrThrow({
    where: { id: appointment.patientId },
  });

  // An explicit walk-in claim wins; otherwise the patient's declared category
  // becomes a pending claim for the secretary to verify at this visit.
  const claimedCategory = priorityCategory || patient.priorityCategory;
  if (claimedCategory) {
    await transaction.priorityRequest.create({
      data: {
        patientId: appointment.patientId,
        appointmentId: appointment.id,
        queueEntryId: queue.id,
        category: claimedCategory,
      },
    });
  }

  await transaction.notification.create({
    data: {
      userId: patient.userId,
      appointmentId: appointment.id,
      queueEntryId: queue.id,
      type: "QUEUE_UPDATE",
      channel: "IN_APP",
      status: "SENT",
      title: "Queue number assigned",
      message: `Your OPD queue number is ${queue.queueNumber}.`,
      sentAt: new Date(),
    },
  });

  await enqueueThirdInLineSms(transaction, session.id);
```

### Update Queue Entry Status

The queue state machine. Only one patient may be called or served at a time, a diagnosis is required before completion, and completion is what creates the draft bill.

`server/src/services/doctorModuleService.js` lines 1315-1510

```js
export async function updateSecretaryQueueEntryStatus(
  userId,
  queueId,
  status,
) {
  const doctor = await getDoctorForUser(userId);
  const queue = await prisma.queue.findFirst({
    where: {
      id: queueId,
      queueSession: { doctorId: doctor.id },
    },
    include: {
      patient: true,
      appointment: true,
      queueSession: true,
    },
  });

  if (!queue) {
    throw new AppError("Queue entry not found.", 404);
  }

  if (queue.queueSession.status === "CLOSED") {
    throw new AppError("A closed queue session cannot be changed.", 409);
  }

  if (status === "CALLED" && queue.queueSession.status !== "OPEN") {
    throw new AppError("Resume the queue session before calling a patient.", 409);
  }

  const transitions = {
    WAITING: ["CALLED", "SKIPPED", "CANCELLED"],
    CALLED: ["SERVING", "SKIPPED", "CANCELLED"],
    SERVING: ["COMPLETED", "CANCELLED"],
    SKIPPED: ["CALLED", "CANCELLED"],
  };
  if (!(transitions[queue.status] ?? []).includes(status)) {
    throw new AppError(
      `Queue status cannot change from ${queue.status} to ${status}.`,
      409,
    );
  }

  const queueData = { status };
  const appointmentData = {};
  if (status === "CALLED") {
    queueData.calledAt = new Date();
    appointmentData.status = "IN_QUEUE";
  }
  if (status === "SERVING") {
    queueData.serviceStartedAt = new Date();
    appointmentData.status = "IN_CONSULTATION";
  }
  if (status === "COMPLETED") {
    if (!queue.appointment?.diagnosis?.trim()) {
      throw new AppError(
        "The doctor must record a diagnosis before the appointment can be completed.",
        409,
      );
    }
    queueData.completedAt = new Date();
    appointmentData.status = "COMPLETED";
    appointmentData.completedAt = new Date();
  }
  if (status === "SKIPPED") {
    queueData.skippedAt = new Date();
    appointmentData.status = "NO_SHOW";
  }
  if (status === "CANCELLED") {
    appointmentData.status = "CANCELLED";
    appointmentData.cancelledAt = new Date();
    appointmentData.cancelledById = userId;
    appointmentData.cancellationReason =
      "Cancelled by the doctor's secretary from queue.";
  }

  try {
    await prisma.$transaction(
      async (transaction) => {
        if (["CALLED", "SERVING"].includes(status)) {
          await restorePatient({ actorUserId: userId }, queue.patientId, {
            automatic: true,
            database: transaction,
            missingIsError: false,
          });
        }
        if (["CALLED", "SERVING"].includes(status)) {
          const activeEntry = await transaction.queue.findFirst({
            where: {
              queueSessionId: queue.queueSessionId,
              id: { not: queue.id },
              status: { in: ["CALLED", "SERVING"] },
            },
            select: { queueNumber: true },
          });

          if (activeEntry) {
            throw new AppError(
              `Finish queue number ${activeEntry.queueNumber} before calling another patient.`,
              409,
            );
          }
        }

        await transaction.queue.update({
          where: { id: queueId },
          data: queueData,
        });

        if (queue.appointment && Object.keys(appointmentData).length > 0) {
          await transaction.appointment.update({
            where: { id: queue.appointment.id },
            data: appointmentData,
          });
          if (appointmentData.status === "COMPLETED") {
            await ensureConsultationCharge(
              transaction,
              userId,
              queue.appointment.id,
            );
          }
        }

        if (["CALLED", "SERVING"].includes(status)) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: { currentlyServingNumber: queue.queueNumber },
          });
        } else if (
          ["COMPLETED", "SKIPPED", "CANCELLED"].includes(status) &&
          queue.queueSession.currentlyServingNumber === queue.queueNumber
        ) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: { currentlyServingNumber: null },
          });
        }

        await transaction.notification.create({
          data: {
            userId: queue.patient.userId,
            appointmentId: queue.appointmentId,
            queueEntryId: queue.id,
            type: "QUEUE_UPDATE",
            channel: "IN_APP",
            status: "SENT",
            title: "Queue status updated",
            message: `Queue number ${queue.queueNumber} is now ${status.toLowerCase()}.`,
            sentAt: new Date(),
          },
        });

        await enqueueThirdInLineSms(transaction, queue.queueSessionId);

        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "QUEUE_STATUS_CHANGED",
            entityType: "QUEUE",
            entityId: queueId,
            newValues: {
              from: queue.status,
              to: status,
              doctorId: doctor.id,
            },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "The queue changed while it was being updated. Refresh the queue.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();

  const updated = await prisma.queue.findUniqueOrThrow({
    where: { id: queueId },
    include: {
      patient: true,
      appointment: true,
      priorityRequest: true,
    },
  });

  return {
    id: updated.id,
    queueNumber: updated.queueNumber,
    status: updated.status,
  };
}
```

### Verify Priority Claim

The assigned doctor's secretary verifies the claim against physical identification at the clinic. A claim may be reviewed only while the patient is still waiting or called, and both outcomes notify the patient.

`server/src/services/doctorModuleService.js` lines 1673-1758

```js
export async function verifySecretaryPriorityRequest(
  userId,
  requestId,
  input,
) {
  const doctor = await getDoctorForUser(userId);
  const existing = await prisma.priorityRequest.findFirst({
    where: {
      id: requestId,
      queue: { queueSession: { doctorId: doctor.id } },
    },
    include: { patient: true, queue: { include: { queueSession: true } } },
  });
  if (!existing) {
    throw new AppError("Priority request not found.", 404);
  }
  if (existing.status !== "PENDING") {
    throw new AppError("This priority request has already been reviewed.", 409);
  }
  if (!isPriorityClaimReviewable(existing)) {
    throw new AppError(
      "This patient is no longer waiting, so the priority claim can no longer be reviewed.",
      409,
    );
  }

  const isApproved = input.status === "APPROVED";
  const categoryLabel = priorityCategoryLabels[existing.category];
  const note = input.verificationNote?.trim() || null;
  const title = isApproved ? "Priority approved" : "Priority not approved";
  const message = isApproved
    ? `Your ${categoryLabel} priority was verified. You are now placed ahead of regular waiting patients.`
    : `Your ${categoryLabel} priority could not be verified${note ? `: ${note}` : "."}`;

  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.priorityRequest.update({
      where: { id: requestId },
      data: {
        status: input.status,
        verificationNote: note,
        verifiedById: userId,
        verifiedAt: new Date(),
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PRIORITY_REQUEST_VERIFIED",
        entityType: "PRIORITY_REQUEST",
        entityId: requestId,
        newValues: {
          category: existing.category,
          status: input.status,
          note,
          doctorId: doctor.id,
        },
      },
    });
    await transaction.notification.create({
      data: {
        userId: existing.patient.userId,
        appointmentId: existing.appointmentId,
        queueEntryId: existing.queueEntryId,
        type: "QUEUE_UPDATE",
        channel: "IN_APP",
        status: "SENT",
        title,
        message,
        sentAt: new Date(),
      },
    });
    if (isApproved) {
      await enqueueThirdInLineSms(
        transaction,
        existing.queue.queueSessionId,
      );
    }
    return request;
  });
  void triggerSmsDispatch();
  return {
    id: updated.id,
    status: updated.status,
    verificationNote: updated.verificationNote,
  };
}
```

### Third-In-Line SMS Alert

Third place is counted on the same order the board shows, and the deduplication key makes repeated recalculation unable to send the same queue entry twice.

`server/src/services/smsService.js` lines 73-180

```js
}

async function enqueueSmsNotification(transaction, input) {
  let recipient = rawRecipient(input.recipient);
  let status = "PENDING";
  let failureReason = null;

  try {
    recipient = normalizePhilippineMobileNumber(input.recipient);
  } catch (error) {
    status = "FAILED";
    failureReason = failureText(error);
  }

  return transaction.notification.createMany({
    data: [
      {
        userId: input.userId,
        appointmentId: input.appointmentId ?? null,
        queueEntryId: input.queueEntryId ?? null,
        type: input.type,
        channel: "SMS",
        status,
        title: input.title,
        message: input.message,
        recipient,
        deduplicationKey: input.deduplicationKey,
        failureReason,
      },
    ],
    skipDuplicates: true,
  });
}

async function findThirdInLineCandidate(transaction, queueSessionId) {
  if (!queueSessionId) return null;

  const session = await transaction.queueSession.findUnique({
    where: { id: queueSessionId },
    include: { doctor: true },
  });
  if (!session || session.status !== "OPEN") return null;

  const activeQueues = await transaction.queue.findMany({
    where: {
      queueSessionId,
      status: { in: activeQueueStatuses },
    },
    include: {
      patient: {
        select: { userId: true, contactNumber: true },
      },
      priorityRequest: {
        select: { status: true },
      },
      appointment: {
        select: { startTime: true, source: true, bookingPath: true },
      },
    },
  });

  // Third place must be counted on the same order the secretary board shows.
  const queue = orderQueueBoard(activeQueues)[2];
  if (!queue || queue.status !== "WAITING") return null;
  return { queue, session };
}

export async function isQueueThirdInLine(
  transaction,
  queueSessionId,
  queueId,
) {
  const candidate = await findThirdInLineCandidate(
    transaction,
    queueSessionId,
  );
  return candidate?.queue.id === queueId;
}

export async function enqueueThirdInLineSms(transaction, queueSessionId) {
  const candidate = await findThirdInLineCandidate(
    transaction,
    queueSessionId,
  );
  if (!candidate) return 0;
  const { queue, session } = candidate;

  const doctor = fullName(session.doctor);
  const room = session.doctor.roomNumber
    ? ` near room ${session.doctor.roomNumber}`
    : " near the clinic";
  const message = cleanMessageText(
    `e-OPD: Queue #${queue.queueNumber}, you are now 3rd in line for Dr. ${doctor}. Please be ready${room}.`,
    320,
  );

  const result = await enqueueSmsNotification(transaction, {
    userId: queue.patient.userId,
    appointmentId: queue.appointmentId,
    queueEntryId: queue.id,
    type: "QUEUE_UPDATE",
    title: "Your turn is near",
    message,
    recipient: queue.patient.contactNumber,
    deduplicationKey: `sms:queue-near:${queue.id}`,
  });
  return result.count;
}
```

### Automatic Queue Session Closure

A session closes once the clinic's configured end time has passed and nobody is still waiting, called, or being served. Closure is system-controlled; a secretary may only pause and resume.

`server/src/services/queueSessionClosureService.js` lines 1-169

```js
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const closableSessionStatuses = ["OPEN", "PAUSED"];
const dayOfWeekByIndex = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function latestTime(times) {
  return times.filter(Boolean).sort((left, right) => right.localeCompare(left))[0] ?? null;
}

async function getClinicEndTime(session) {
  const queueDateText = dateText(session.queueDate);
  const queueDate = toDatabaseDate(queueDateText);
  const dayOfWeek = dayOfWeekByIndex[queueDate.getUTCDay()];

  const [schedules, exceptions, queuedAppointments] = await Promise.all([
    prisma.doctorSchedule.findMany({
      where: {
        doctorId: session.doctorId,
        dayOfWeek,
        isActive: true,
        effectiveFrom: { lte: queueDate },
        OR: [
          { effectiveUntil: null },
          { effectiveUntil: { gte: queueDate } },
        ],
      },
      select: { endTime: true },
    }),
    prisma.scheduleException.findMany({
      where: {
        doctorId: session.doctorId,
        exceptionDate: queueDate,
      },
      select: { type: true, startTime: true, endTime: true },
    }),
    prisma.queue.findMany({
      where: { queueSessionId: session.id },
      select: { appointment: { select: { endTime: true } } },
    }),
  ]);

  const isUnavailableForWholeDay = exceptions.some(
    (exception) =>
      exception.type === "UNAVAILABLE" &&
      !exception.startTime &&
      !exception.endTime,
  );
  const configuredEndTimes = [
    ...(isUnavailableForWholeDay
      ? []
      : schedules.map((schedule) => schedule.endTime)),
    ...exceptions
      .filter((exception) => exception.type === "AVAILABLE_OVERRIDE")
      .map((exception) => exception.endTime),
  ];

  return (
    latestTime(configuredEndTimes) ??
    latestTime(
      queuedAppointments.map((queue) => queue.appointment?.endTime),
    )
  );
}

/**
 * Closes ended queue sessions after all active patients have been resolved.
 * @param options - Optional filters and clock overrides for deterministic checks.
 * @returns Number of queue sessions closed.
 */
export async function autoCloseEndedQueueSessions(options = {}) {
  const now = options.now ?? new Date();
  const currentDateText =
    options.currentDateText ?? getBusinessDateText(now);
  const currentTimeText =
    options.currentTimeText ?? getBusinessTimeText(now);
  const currentDate = toDatabaseDate(currentDateText);
  const sessions = await prisma.queueSession.findMany({
    where: {
      status: { in: closableSessionStatuses },
      queueDate: { lte: currentDate },
      ...(options.doctorId ? { doctorId: options.doctorId } : {}),
      ...(options.queueSessionId ? { id: options.queueSessionId } : {}),
      queues: {
        none: { status: { in: activeQueueStatuses } },
      },
    },
  });

  let closedCount = 0;

  for (const session of sessions) {
    const sessionDateText = dateText(session.queueDate);
    let clinicEndTime = null;

    if (sessionDateText === currentDateText) {
      clinicEndTime = await getClinicEndTime(session);
      if (!clinicEndTime || currentTimeText < clinicEndTime) {
        continue;
      }
    }

    const wasClosed = await prisma.$transaction(async (transaction) => {
      const result = await transaction.queueSession.updateMany({
        where: {
          id: session.id,
          status: { in: closableSessionStatuses },
          queues: {
            none: { status: { in: activeQueueStatuses } },
          },
        },
        data: {
          status: "CLOSED",
          currentlyServingNumber: null,
          closedById: null,
          closedAt: now,
        },
      });

      if (result.count === 0) {
        return false;
      }

      await transaction.auditTrail.create({
        data: {
          action: "QUEUE_SESSION_AUTO_CLOSED",
          entityType: "QUEUE_SESSION",
          entityId: session.id,
          oldValues: { status: session.status },
          newValues: {
            status: "CLOSED",
            doctorId: session.doctorId,
            queueDate: sessionDateText,
            clinicEndTime,
            reason:
              sessionDateText < currentDateText
                ? "PAST_CLINIC_DATE"
                : "CLINIC_END_TIME_REACHED",
          },
        },
      });

      return true;
    });

    if (wasClosed) {
      closedCount += 1;
    }
  }

  return closedCount;
}
```

### Real-Time Change Broadcast

The Socket.IO gateway. A socket is authenticated and MFA-checked on the same rules as the HTTP API before it may receive change notices.

`server/src/realtime.js` lines 1-77

```js
import { clerkClient } from "@clerk/express";
import { Server } from "socket.io";
import { isAllowedOrigin } from "./config/allowedOrigin.js";
import { clerkEnv, env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { hasVerifiedSecondFactor, requiresPersonnelMfa } from "./security/mfaPolicy.js";

let io = null;

export function publishDataChanged() {
  io?.emit("data:changed");
}

export async function authenticateSocket(socket) {
  const origin = socket.handshake.headers.origin;
  const token = socket.handshake.auth?.token;

  if (!origin || !isAllowedOrigin(origin)) {
    throw new Error("This origin is not allowed.");
  }
  if (!clerkEnv.isConfigured || typeof token !== "string" || !token) {
    throw new Error("Authentication is required.");
  }

  const request = new Request(`${origin}/socket.io/`, {
    headers: { authorization: `Bearer ${token}`, origin },
  });
  const requestState = await clerkClient.authenticateRequest(request, {
    acceptsToken: "session_token",
    authorizedParties: [origin],
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
    secretKey: env.CLERK_SECRET_KEY,
  });
  const auth = requestState.toAuth();
  if (!auth.isAuthenticated || !auth.userId) {
    throw new Error("Your Clerk session is invalid or expired.");
  }

  const user = await prisma.user.findUnique({
    where: { firebaseUid: `clerk:${auth.userId}` },
    select: {
      id: true,
      status: true,
      role: { select: { code: true, isActive: true } },
    },
  });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new Error("Your account is unavailable or has not been linked to e-OPD.");
  }
  if (requiresPersonnelMfa(user.role.code) && !hasVerifiedSecondFactor(auth)) {
    throw new Error("Complete authenticator verification before accessing hospital tools.");
  }

  socket.data.userId = user.id;
  socket.data.role = user.role.code;
}

export function attachRealtime(httpServer) {
  const server = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        callback(null, Boolean(origin && isAllowedOrigin(origin)));
      },
    },
    allowRequest(request, callback) {
      const origin = request.headers.origin;
      callback(null, Boolean(origin && isAllowedOrigin(origin)));
    },
  });

  server.use((socket, next) => {
    authenticateSocket(socket).then(() => next(), next);
  });

  io = server;
  return server;
}
```

## Report Generation

### Build Report Data Set

One query and column set per report type: appointments, patient visits, queue history, payments, and doctor schedules.

`server/src/services/staffOperationsService.js` lines 1081-1196

```js
async function buildReport(type, filters) {
  const dateFilter = appointmentDateFilter(filters);

  if (type === "APPOINTMENTS" || type === "PATIENT_VISITS") {
    const appointments = await prisma.appointment.findMany({
      where: {
        appointmentDate: dateFilter,
        status: type === "PATIENT_VISITS" ? "COMPLETED" : undefined,
      },
      include: { patient: true, doctor: true },
      orderBy: [{ appointmentDate: "asc" }, { startTime: "asc" }],
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "time", label: "Time" },
        { key: "patient", label: "Patient" },
        { key: "doctor", label: "Doctor" },
        { key: "source", label: "Source" },
        { key: "status", label: "Status" },
      ],
      rows: appointments.map((appointment) => ({
        date: dateText(appointment.appointmentDate),
        time: `${appointment.startTime}-${appointment.endTime}`,
        patient: fullName(appointment.patient),
        doctor: fullName(appointment.doctor),
        source: appointment.source,
        status: appointment.status,
      })),
    };
  }

  if (type === "QUEUE") {
    const queues = await prisma.queue.findMany({
      where: { queueSession: { queueDate: dateFilter } },
      include: {
        patient: true,
        priorityRequest: true,
        queueSession: { include: { doctor: true } },
      },
      orderBy: { checkedInAt: "asc" },
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "doctor", label: "Doctor" },
        { key: "number", label: "Queue Number" },
        { key: "patient", label: "Patient" },
        { key: "status", label: "Status" },
        { key: "priority", label: "Priority Category" },
        { key: "verification", label: "Priority Verification" },
      ],
      rows: queues.map((queue) => ({
        date: dateText(queue.queueSession.queueDate),
        doctor: fullName(queue.queueSession.doctor),
        number: queue.queueNumber,
        patient: fullName(queue.patient),
        status: queue.status,
        priority: queue.priorityRequest?.category ?? "",
        verification: queue.priorityRequest?.status ?? "",
      })),
    };
  }

  if (type === "PAYMENTS") {
    const payments = await prisma.paymentRecord.findMany({
      where: { appointment: { appointmentDate: dateFilter } },
      include: paymentInclude,
      orderBy: { createdAt: "asc" },
    });
    return {
      headers: [
        { key: "date", label: "Date" },
        { key: "patient", label: "Patient" },
        { key: "doctor", label: "Doctor" },
        { key: "due", label: "Amount Due" },
        { key: "paid", label: "Amount Paid" },
        { key: "method", label: "Method" },
        { key: "status", label: "Status" },
      ],
      rows: payments.map((payment) => ({
        date: dateText(payment.appointment.appointmentDate),
        patient: fullName(payment.appointment.patient),
        doctor: fullName(payment.appointment.doctor),
        due: Number(payment.amountDue).toFixed(2),
        paid: Number(payment.amountPaid).toFixed(2),
        method: payment.method,
        status: payment.status,
      })),
    };
  }

  const schedules = await prisma.doctorSchedule.findMany({
    include: { doctor: true },
    orderBy: [{ doctor: { lastName: "asc" } }, { dayOfWeek: "asc" }],
  });
  return {
    headers: [
      { key: "doctor", label: "Doctor" },
      { key: "day", label: "Day" },
      { key: "start", label: "Start Time" },
      { key: "end", label: "End Time" },
      { key: "slot", label: "Slot Minutes" },
      { key: "capacity", label: "Patients Per Slot" },
      { key: "active", label: "Active" },
    ],
    rows: schedules.map((schedule) => ({
      doctor: fullName(schedule.doctor),
      day: schedule.dayOfWeek,
      start: schedule.startTime,
      end: schedule.endTime,
      slot: schedule.slotDurationMinutes,
      capacity: schedule.maxPatients,
      active: schedule.isActive ? "Yes" : "No",
    })),
  };
```

### Comma-Separated Value Conversion

`server/src/services/staffOperationsService.js` lines 1051-1079

```js
function exportDirectory() {
  return path.resolve(process.cwd(), env.EXPORT_DIRECTORY);
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(headers, rows) {
  const lines = [
    headers.map((header) => csvEscape(header.label)).join(","),
    ...rows.map((row) =>
      headers.map((header) => csvEscape(row[header.key])).join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

function appointmentDateFilter(filters) {
  if (!filters.dateFrom && !filters.dateTo) return undefined;
  return {
    ...(filters.dateFrom
      ? { gte: toDatabaseDate(filters.dateFrom) }
      : {}),
    ...(filters.dateTo ? { lte: toDatabaseDate(filters.dateTo) } : {}),
  };
}
```

### Create Report

The report row is written first, so a failed export is recorded as failed instead of disappearing.

`server/src/services/staffOperationsService.js` lines 1223-1274

```js
export async function createReport(userId, input) {
  await getStaffForUser(userId);
  const filters = {
    dateFrom: input.dateFrom || null,
    dateTo: input.dateTo || null,
  };
  const record = await prisma.report.create({
    data: {
      type: input.type,
      format: "CSV",
      filters,
      generatedById: userId,
    },
  });

  try {
    const exportData = await buildReport(input.type, filters);
    const directory = exportDirectory();
    await fs.mkdir(directory, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/gu, "-");
    const fileName = `${input.type.toLowerCase()}-${stamp}.csv`;
    const storagePath = path.join(directory, fileName);
    await fs.writeFile(
      storagePath,
      toCsv(exportData.headers, exportData.rows),
      "utf8",
    );
    const updated = await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "READY",
        fileName,
        storagePath,
        generatedAt: new Date(),
      },
    });
    await writeAudit(userId, "REPORT_GENERATED", "REPORT", record.id, {
      type: input.type,
      rows: exportData.rows.length,
    });
    return serializeReport(updated);
  } catch (error) {
    await prisma.report.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        errorMessage: String(error.message).slice(0, 500),
      },
    });
    throw error;
  }
}
```

### Download Report

Downloads stream through the API, and the stored path is confirmed to resolve inside the export directory before the file is served.

`server/src/services/staffOperationsService.js` lines 1276-1295

```js
export async function getReportDownload(userId, reportId) {
  await getStaffForUser(userId);
  const report = await prisma.report.findFirst({
    where: { id: reportId, generatedById: userId, status: "READY" },
  });
  if (!report?.storagePath || !report.fileName) {
    throw new AppError("Completed report not found.", 404);
  }
  const directory = exportDirectory();
  const resolvedPath = path.resolve(report.storagePath);
  if (!resolvedPath.startsWith(`${directory}${path.sep}`)) {
    throw new AppError("The report path is invalid.", 400);
  }
  try {
    await fs.access(resolvedPath);
  } catch {
    throw new AppError("The report file is no longer available.", 404);
  }
  return { fileName: report.fileName, storagePath: resolvedPath };
}
```

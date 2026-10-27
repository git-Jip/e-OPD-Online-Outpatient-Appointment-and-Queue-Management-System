import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import jwt from "jsonwebtoken";
import { AppError } from "../common/utils/AppError.js";
import { env, supabaseAuthEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";

const attemptWindowMs = 15 * 60 * 1000;
const maximumFailures = 5;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unavailable() {
  return { statusCode: 503, body: {
    message: "Password sign-in is temporarily unavailable. Please try again shortly.",
    details: { code: "PASSWORD_LOGIN_UNAVAILABLE" },
  } };
}

function blocked(blockedUntil, currentTime) {
  const retryAfter = Math.max(1, Math.ceil((blockedUntil.getTime() - currentTime.getTime()) / 1000));
  return { statusCode: 429, retryAfter, body: {
    message: "Too many incorrect passwords. Try again when the temporary block ends.",
    details: { code: "PASSWORD_LOGIN_BLOCKED", blockedUntil: blockedUntil.toISOString(), retryAfterSeconds: retryAfter },
  } };
}

// A fresh client keeps one person's provider session out of subsequent requests.
async function verifyProviderCredentials({ email, password }) {
  if (!supabaseAuthEnv.isConfigured) return { error: { status: 503 } };
  const client = createClient(env.SUPABASE_AUTH_URL, env.SUPABASE_AUTH_PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: (url, options = {}) => fetch(url, {
      ...options,
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000),
    }) },
  });
  return client.auth.signInWithPassword({ email, password });
}

// Only trusted responses from the provider verifier reach this function. Client
// supplied tokens are verified separately by verifySupabaseAccessToken.
function providerSession(result, currentTime) {
  const session = result.data?.session;
  const user = result.data?.user;
  if (!session?.access_token || !session.refresh_token || !user?.id || user.is_anonymous) return null;
  const claims = jwt.decode(session.access_token);
  if (!claims || typeof claims === "string" || !uuidPattern.test(user.id) ||
      claims.sub !== user.id || !uuidPattern.test(claims.session_id ?? "") ||
      claims.iss !== `${env.SUPABASE_AUTH_URL?.replace(/\/$/, "")}/auth/v1` ||
      claims.role !== "authenticated" || !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= currentTime.getTime()) return null;
  return { sessionId: claims.session_id, authUserId: user.id,
    session: { access_token: session.access_token, refresh_token: session.refresh_token } };
}

export async function signInWithPassword(input, {
  database = prisma,
  verifyCredentials = verifyProviderCredentials,
  now = () => new Date(),
} = {}) {
  const email = input.email.trim().toLowerCase();
  const emailHash = createHmac("sha256", env.JWT_SECRET).update(email).digest("hex");
  try {
    return await database.$transaction(async (transaction) => {
      // One durable counter across server instances, including simultaneous attempts.
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('e-opd:password-login'), hashtext(${emailHash}))::text`;
      const previous = await transaction.passwordLoginAttempt.findUnique({ where: { emailHash } });
      const startedAt = now();
      if (previous?.blockedUntil > startedAt) return blocked(previous.blockedUntil, startedAt);

      let result;
      try {
        result = await verifyCredentials({ ...input, email });
      } catch {
        return unavailable();
      }
      const currentTime = now();
      if (result?.error?.code === "invalid_credentials") {
        const inWindow = previous && !previous.blockedUntil &&
          currentTime.getTime() - previous.windowStartedAt.getTime() < attemptWindowMs;
        const failureCount = inWindow ? previous.failureCount + 1 : 1;
        const blockedUntil = failureCount >= maximumFailures
          ? new Date(currentTime.getTime() + attemptWindowMs) : null;
        const data = { failureCount, windowStartedAt: inWindow ? previous.windowStartedAt : currentTime, blockedUntil };
        await transaction.passwordLoginAttempt.upsert({ where: { emailHash },
          create: { emailHash, ...data }, update: data });
        // Return, rather than throw, so the failed-password count is committed.
        return blockedUntil ? blocked(blockedUntil, currentTime) : { statusCode: 401, body: {
          message: "Invalid email or password.",
          details: { code: "INVALID_CREDENTIALS", attemptsRemaining: maximumFailures - failureCount },
        } };
      }
      if (result?.error?.status === 429) return { statusCode: 429, body: {
        message: "Sign-in is busy. Please wait a few minutes and try again.",
        details: { code: "PASSWORD_PROVIDER_LIMIT" },
      } };
      if (result?.error?.code === "email_not_confirmed") return { statusCode: 403, body: {
        message: "Verify your email address before signing in.", details: { code: "EMAIL_NOT_CONFIRMED" },
      } };
      if (!result || result.error) return unavailable();
      const approved = providerSession(result, currentTime);
      if (!approved) return unavailable();
      const existing = await transaction.passwordLoginGrant.findUnique({ where: { sessionId: approved.sessionId } });
      if (existing && existing.authUserId !== approved.authUserId) return unavailable();
      await transaction.passwordLoginGrant.upsert({ where: { sessionId: approved.sessionId },
        create: { sessionId: approved.sessionId, authUserId: approved.authUserId }, update: {} });
      await transaction.passwordLoginAttempt.deleteMany({ where: { emailHash } });
      return { statusCode: 200, body: { session: approved.session } };
    }, { maxWait: 10000, timeout: 20000 });
  } catch (error) {
    if (["P2024", "P2028", "P2034"].includes(error.code)) return unavailable();
    throw error;
  }
}

export async function requirePasswordLoginGrant(claims, authUserId, database = prisma) {
  if (!Array.isArray(claims.amr) || !claims.amr.some((method) => method.method === "password")) return;
  const grant = await database.passwordLoginGrant.findUnique({ where: { sessionId: claims.session_id } });
  if (!grant || grant.authUserId !== authUserId) {
    throw new AppError("Use the e-OPD sign-in page to sign in with your password.", 401,
      { code: "PASSWORD_LOGIN_REQUIRED" });
  }
}

import { createClient } from "@supabase/supabase-js";
import jwt from "jsonwebtoken";
import { AppError } from "../common/utils/AppError.js";
import { env, supabaseAuthEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { requirePasswordLoginGrant } from "../services/passwordLoginService.js";
import { assertFreshRestoreAuthentication } from "../services/hospitalRecoveryState.js";

const identityPrefix = "supabase:";
let publicClient;
let adminClient;

function createAuthClient(key) {
  return createClient(env.SUPABASE_AUTH_URL, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export function getSupabaseAuthClient() {
  if (!supabaseAuthEnv.isConfigured) {
    throw new AppError("Supabase authentication is not configured.", 503);
  }
  publicClient ??= createAuthClient(env.SUPABASE_AUTH_PUBLISHABLE_KEY);
  return publicClient;
}

export function getSupabaseAuthAdmin() {
  if (!supabaseAuthEnv.isAdminConfigured) {
    throw new AppError("Supabase administrator access is not configured.", 503);
  }
  adminClient ??= createAuthClient(env.SUPABASE_AUTH_SECRET_KEY);
  return adminClient;
}

export function supabaseIdentityId(userId) {
  return `${identityPrefix}${userId}`;
}

export function getLinkedSupabaseUserId(value) {
  return typeof value === "string" && value.startsWith(identityPrefix)
    ? value.slice(identityPrefix.length) || null
    : null;
}

export async function verifySupabaseAccessToken(token) {
  if (typeof token !== "string" || !token) {
    throw new AppError("Authentication is required.", 401);
  }
  const { data, error } = await getSupabaseAuthClient().auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) {
    throw new AppError("Your session is invalid or expired.", 401);
  }
  const claims = jwt.decode(token);
  const issuer = `${env.SUPABASE_AUTH_URL.replace(/\/$/, "")}/auth/v1`;
  if (!claims || typeof claims === "string" || claims.sub !== data.user.id ||
      claims.iss !== issuer || claims.role !== "authenticated" ||
      !/^[0-9a-f-]{36}$/i.test(claims.session_id ?? "") ||
      !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()) {
    throw new AppError("Your session is invalid or expired.", 401);
  }
  const authenticatedAt = new Date(Math.max(0, ...(Array.isArray(claims.amr)
    ? claims.amr.filter(method => method.method !== "token_refresh").map(method => Number(method.timestamp) || 0)
    : [])) * 1000);
  await assertFreshRestoreAuthentication(authenticatedAt);
  await requirePasswordLoginGrant(claims, data.user.id);
  return {
    user: data.user,
    sessionId: claims.session_id,
    expiresAt: new Date(claims.exp * 1000),
    issuedAt: new Date(claims.iat * 1000),
    authenticatedAt,
    token,
  };
}

export async function rememberAuthSession(identity, localUserId, database = prisma) {
  const updated = await database.userAuthSession.updateMany({
    where: { id: identity.sessionId, userId: localUserId, revokedAt: null },
    data: { expiresAt: identity.expiresAt, lastSeenAt: new Date() },
  });
  if (updated.count) return;
  try {
    await database.userAuthSession.create({
      data: { id: identity.sessionId, userId: localUserId, expiresAt: identity.expiresAt },
    });
  } catch (error) {
    if (error.code !== "P2002") throw error;
    const retry = await database.userAuthSession.updateMany({
      where: { id: identity.sessionId, userId: localUserId, revokedAt: null },
      data: { expiresAt: identity.expiresAt, lastSeenAt: new Date() },
    });
    if (!retry.count) throw new AppError("Your session is invalid or expired.", 401);
  }
}

export async function getIdentitySession(sessionId, database = prisma) {
  const session = await database.userAuthSession.findUnique({
    where: { id: sessionId },
    include: { user: { select: { firebaseUid: true } } },
  });
  const userId = getLinkedSupabaseUserId(session?.user.firebaseUid);
  if (!session || !userId || session.revokedAt || session.expiresAt <= new Date()) {
    return null;
  }
  return {
    id: session.id,
    userId,
    status: "active",
    expireAt: Math.floor(session.expiresAt.getTime() / 1000),
  };
}

export async function getIdentityUser(userId) {
  const { data, error } = await getSupabaseAuthAdmin().auth.admin.getUserById(userId);
  if (error || !data.user) {
    throw new AppError("Account verification is temporarily unavailable.", 503);
  }
  const user = data.user;
  const localUser = await prisma.user.findUnique({
    where: { firebaseUid: supabaseIdentityId(user.id) },
    select: { termsAcceptedAt: true },
  });
  return {
    ...user,
    primaryEmailAddress: user.email ? {
      emailAddress: user.email,
      verification: { status: user.email_confirmed_at ? "verified" : "unverified" },
    } : null,
    legalAcceptedAt: localUser?.termsAcceptedAt?.toISOString() ?? null,
  };
}

export async function inviteSupabaseUser({ emailAddress, redirectUrl }) {
  const { data, error } = await getSupabaseAuthAdmin().auth.admin.inviteUserByEmail(
    emailAddress,
    { redirectTo: redirectUrl },
  );
  if (error || !data.user) {
    const providerFailure = {
      status: error?.status ?? null,
      code: error?.code ?? null,
      message: error?.message ?? "Supabase did not return an invited user.",
    };
    console.error("Supabase invitation failed", providerFailure);
    throw new AppError("The account invitation could not be sent.", 502, providerFailure);
  }
  return data.user;
}

// This is an application session registry. It lets the API reject signed JWTs
// immediately after local sign-out or an administrator's MFA recovery.
export const identityClient = {
  users: {
    getUser: getIdentityUser,
    async getUserList({ emailAddress = [], limit = 2 }) {
      const matches = [];
      for (let page = 1; page <= 100 && matches.length < limit; page += 1) {
        const { data, error } = await getSupabaseAuthAdmin().auth.admin.listUsers({
          page, perPage: 1000,
        });
        if (error) throw error;
        for (const user of data.users) {
          if (!emailAddress.some((email) => email.toLowerCase() === user.email?.toLowerCase())) continue;
          matches.push({
            ...user,
            emailAddresses: [{
              emailAddress: user.email,
              verification: { status: user.email_confirmed_at ? "verified" : "unverified" },
            }],
          });
        }
        if (data.users.length < 1000) break;
      }
      return { data: matches.slice(0, limit) };
    },
  },
  sessions: {
    getSession: getIdentitySession,
    async getSessionList({ userId, status, limit = 500, offset = 0 }) {
      const localUser = await prisma.user.findUnique({
        where: { firebaseUid: supabaseIdentityId(userId) },
        select: { id: true },
      });
      if (!localUser) return { data: [], totalCount: 0 };
      const where = {
        userId: localUser.id,
        ...(status === "active" ? { revokedAt: null, expiresAt: { gt: new Date() } } : {}),
      };
      const [rows, totalCount] = await Promise.all([
        prisma.userAuthSession.findMany({ where, skip: offset, take: limit }),
        prisma.userAuthSession.count({ where }),
      ]);
      return {
        data: rows.map((row) => ({
          id: row.id,
          userId,
          status: row.revokedAt ? "revoked" : "active",
          expireAt: Math.floor(row.expiresAt.getTime() / 1000),
        })),
        totalCount,
      };
    },
    async revokeSession(id) {
      await prisma.userAuthSession.update({ where: { id }, data: { revokedAt: new Date() } });
    },
  },
  invitations: { createInvitation: inviteSupabaseUser },
};

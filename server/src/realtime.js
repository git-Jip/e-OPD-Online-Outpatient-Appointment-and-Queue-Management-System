import { clerkClient } from "@clerk/express";
import { Server } from "socket.io";
import { isAllowedOrigin } from "./config/allowedOrigin.js";
import { clerkEnv, env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import {
  enforceSessionMfa,
  isApplicationMfaAuthorizationEnabled,
} from "./middleware/auth.js";
import { requireActiveClerkSession } from "./security/clerkSessionStatus.js";

let io = null;

export function publishDataChanged() {
  if (!io) return;
  if (!isApplicationMfaAuthorizationEnabled()) {
    io.emit("data:changed");
    return;
  }
  void emitApplicationMfaDataChanged(io.sockets.sockets.values());
}

export async function emitApplicationMfaDataChanged(sockets, {
  database = prisma,
  fetchSession = (id) => clerkClient.sessions.getSession(id),
  now = () => new Date(),
} = {}) {
  await Promise.all(Array.from(sockets, async (socket) => {
    if (!socket.connected) return;
    try {
      const { userId, role, clerkUserId, clerkSessionId } = socket.data ?? {};
      if (!userId || !role || !clerkUserId || !clerkSessionId) {
        throw new Error("Socket identity is incomplete.");
      }
      const [user, session] = await Promise.all([
        database.user.findUnique({
          where: { id: userId },
          select: {
            firebaseUid: true,
            status: true,
            role: { select: { code: true, isActive: true } },
          },
        }),
        fetchSession(clerkSessionId),
      ]);
      if (!user || user.status !== "ACTIVE" || !user.role.isActive ||
          user.role.code !== role || user.firebaseUid !== `clerk:${clerkUserId}` ||
          session?.id !== clerkSessionId || session.userId !== clerkUserId ||
          session.status !== "active" || !Number.isFinite(session.expireAt) ||
          session.expireAt * 1000 <= now().getTime()) {
        throw new Error("Socket session is no longer active.");
      }
      await enforceSessionMfa({
        clerkAuth: { sessionId: clerkSessionId },
        user: { id: userId, role: { code: role } },
        database,
        applicationMfaEnabled: true,
      });
      if (socket.connected) socket.emit("data:changed");
    } catch {
      socket.disconnect(true);
    }
  }));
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
  if (isApplicationMfaAuthorizationEnabled()) {
    await requireActiveClerkSession({
      clerkUserId: auth.userId,
      clerkSessionId: auth.sessionId,
    });
  }
  await enforceSessionMfa({ clerkAuth: auth, user });

  socket.data.userId = user.id;
  socket.data.role = user.role.code;
  socket.data.clerkUserId = auth.userId;
  socket.data.clerkSessionId = auth.sessionId;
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

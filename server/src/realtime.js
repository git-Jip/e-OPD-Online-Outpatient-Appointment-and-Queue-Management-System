import { Server } from "socket.io";
import { isAllowedOrigin } from "./config/allowedOrigin.js";
import { supabaseAuthEnv } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { enforceSessionMfa } from "./middleware/auth.js";
import {
  getIdentitySession,
  rememberAuthSession,
  supabaseIdentityId,
  verifySupabaseAccessToken,
} from "./security/supabaseIdentity.js";

let io = null;

export function disconnectHospitalClients() {
  io?.disconnectSockets(true);
}

export function publishDataChanged() {
  if (!io) return;
  void emitApplicationMfaDataChanged(io.sockets.sockets.values());
}

export async function emitApplicationMfaDataChanged(sockets, {
  database = prisma,
  fetchSession = (id) => getIdentitySession(id),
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
          user.role.code !== role || user.firebaseUid !== supabaseIdentityId(clerkUserId) ||
          session?.id !== clerkSessionId || session.userId !== clerkUserId ||
          session.status !== "active" || !Number.isFinite(session.expireAt) ||
          session.expireAt * 1000 <= now().getTime()) {
        throw new Error("Socket session is no longer active.");
      }
      await enforceSessionMfa({
        authSession: { sessionId: clerkSessionId },
        user: { id: userId, role: { code: role } },
        database,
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
  if (!supabaseAuthEnv.isConfigured || typeof token !== "string" || !token) {
    throw new Error("Authentication is required.");
  }
  const auth = await verifySupabaseAccessToken(token);

  const user = await prisma.user.findUnique({
    where: { firebaseUid: supabaseIdentityId(auth.user.id) },
    select: {
      id: true,
      status: true,
      role: { select: { code: true, isActive: true } },
    },
  });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new Error("Your account is unavailable or has not been linked to e-OPD.");
  }
  await rememberAuthSession(auth, user.id);
  await enforceSessionMfa({ authSession: auth, user });

  socket.data.userId = user.id;
  socket.data.role = user.role.code;
  socket.data.clerkUserId = auth.user.id;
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

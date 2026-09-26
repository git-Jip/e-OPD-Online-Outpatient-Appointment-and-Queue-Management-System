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

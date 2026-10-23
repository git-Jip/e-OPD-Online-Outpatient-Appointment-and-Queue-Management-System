import { useEffect, useRef } from "react";
import { io } from "socket.io-client";
import { useAuth } from "../contexts/AuthContext.jsx";
import { supabase } from "../config/supabase.js";

async function getToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

const listeners = new Set();
let socket = null;
let connectedUserId = null;
let tokenProvider = null;
let refreshTimer = null;

function refreshSubscribers() {
  if (refreshTimer !== null) return;

  refreshTimer = window.setTimeout(() => {
    refreshTimer = null;
    for (const listener of listeners) listener();
  }, 100);
}

function disconnect() {
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  socket?.disconnect();
  socket = null;
  connectedUserId = null;
  tokenProvider = null;
}

function connect(userId, getToken) {
  tokenProvider = getToken;
  if (socket && connectedUserId === userId) {
    return;
  }

  disconnect();
  tokenProvider = getToken;
  connectedUserId = userId;

  const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";
  const origin = new URL(apiUrl, window.location.origin).origin;
  socket = io(origin, {
    autoConnect: false,
    auth: async (callback) => {
      try {
        callback({ token: await tokenProvider?.() });
      } catch {
        callback({ token: null });
      }
    },
  });
  socket.on("data:changed", refreshSubscribers);
  socket.on("connect", refreshSubscribers);
  socket.connect();
}

// Socket events only signal that data may have changed. Each view reloads its
// own authorized REST data; the event itself carries no patient information.
export function useRealtimeRefresh(callback) {
  const { user } = useAuth();
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (!user?.id) {
      return undefined;
    }

    if (document.querySelector('meta[name="eopd-runtime"]')?.content === "lan") {
      const timer = window.setInterval(() => callbackRef.current(), 5000);
      return () => window.clearInterval(timer);
    }

    const listener = () => callbackRef.current();
    listeners.add(listener);
    connect(user.id, getToken);

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        disconnect();
      }
    };
  }, [user?.id]);
}

import { env } from "./env.js";

const allowedOrigin = new URL(env.CLIENT_URL).origin;

export function isAllowedOrigin(origin) {
  if (!origin || origin === allowedOrigin) {
    return true;
  }

  if (env.NODE_ENV === "production") {
    return false;
  }

  try {
    const parsed = new URL(origin);
    return (
      parsed.origin === origin &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

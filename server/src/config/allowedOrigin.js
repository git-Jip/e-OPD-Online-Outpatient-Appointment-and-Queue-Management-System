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

function originOf(value) {
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

/* Where a browser that leaves the app has to come back to.
 *
 * CLIENT_URL is only a snapshot. In development the tunnel script rewrites it
 * every time the public hostname rotates, so a return URL built from it can
 * point at a host that stopped resolving the moment the tunnel went down --
 * which is what the payment gateway then sends the patient to. The request
 * carries the origin the patient is actually on, and that is the one they must
 * return to, so prefer it and keep CLIENT_URL for callers that have no request
 * of their own. Only origins this server already trusts are accepted. */
export function resolveClientOrigin(req) {
  const candidate =
    req?.headers?.origin || originOf(req?.headers?.referer ?? "");

  return candidate && isAllowedOrigin(candidate) ? candidate : allowedOrigin;
}

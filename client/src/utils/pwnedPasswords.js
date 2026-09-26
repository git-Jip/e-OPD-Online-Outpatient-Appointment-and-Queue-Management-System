/* Pwned Passwords range lookup (k-anonymity).
 *
 * WHAT LEAVES THE BROWSER: five uppercase hex characters of the candidate's
 * SHA-1, in a URL path, over TLS. Never the password, never the full hash,
 * never an email or session token. A 5-character prefix selects one of
 * 1,048,576 buckets, each returning roughly 2,000 hashes, so the prefix is not
 * reversible and carries no identifier.
 *
 * THIS IS A WARNING, NOT A GATE. Clerk enforces the breach check server-side
 * (disable_hibp is false in clerk.config.patch.json), so this exists only to
 * tell the patient BEFORE they fill in both fields and submit. Every failure
 * path returns null, and callers must keep the submit button enabled even when
 * the result is "breached". Turning this into a hard block would let a flaky
 * network silently lock someone out and would create a second enforcement
 * point that can disagree with Clerk.
 */
const RANGE_ENDPOINT = "https://api.pwnedpasswords.com/range";

function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/**
 * @returns {Promise<number|null>} 0 when the password is not in any known
 *   breach, a positive count when it is, and null when the check could not be
 *   performed. null must never be treated as 0.
 */
export async function countPasswordBreaches(password, { signal } = {}) {
  // crypto.subtle is undefined outside a secure context, which includes
  // serving the dev server over a LAN IP (http://192.168.x.x). Degrade, do not
  // throw.
  if (typeof crypto === "undefined" || !crypto.subtle || !password) {
    return null;
  }

  try {
    const digest = await crypto.subtle.digest(
      "SHA-1",
      new TextEncoder().encode(password),
    );
    const hash = toHex(digest);
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);

    const response = await fetch(`${RANGE_ENDPOINT}/${prefix}`, {
      signal,
      credentials: "omit", // denies Cloudflare's __cf_bm cookie a cross-session handle
      mode: "cors",
      headers: { "Add-Padding": "true" },
    });

    if (!response.ok) {
      return null;
    }

    const body = await response.text();

    for (const line of body.split("\n")) {
      const [lineSuffix, lineCount] = line.trim().split(":");

      if (lineSuffix?.toUpperCase() !== suffix) {
        continue;
      }

      const count = Number.parseInt(lineCount, 10);

      // Add-Padding pads the response with synthetic entries whose count is 0.
      // Treating those as hits reports a clean password as breached.
      return Number.isFinite(count) && count > 0 ? count : 0;
    }

    return 0;
  } catch {
    // Offline, DNS, CORS, abort, malformed body -- all mean "unknown".
    return null;
  }
}

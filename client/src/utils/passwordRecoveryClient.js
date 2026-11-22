import { createClient } from "@supabase/supabase-js";

// Recovery proves permission to change a password; it must never replace the
// application's persisted sign-in session or broadcast a sign-in to other tabs.
export function createPasswordRecoveryClient(url, key, { legacyPkce = false } = {}) {
  const storageKey = `eopd-recovery-${crypto.randomUUID()}`;
  const primaryKey = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const memory = new Map();
  const migratedVerifiers = new Set();
  const legacyKey = (name) => legacyPkce && name.startsWith(storageKey)
    && name.endsWith("-code-verifier") ? primaryKey + name.slice(storageKey.length) : null;
  const storage = {
    getItem(name) {
      if (memory.has(name)) return memory.get(name);
      const original = legacyKey(name);
      if (!original) return null;
      // Previously issued PKCE links may use the main client's verifier. Read
      // only verifier records, never its session, tokens, or cached identity.
      const value = globalThis.localStorage?.getItem(original) ?? null;
      if (value !== null) migratedVerifiers.add(name);
      return value;
    },
    setItem(name, value) { memory.set(name, value); },
    removeItem(name) {
      memory.delete(name);
      if (migratedVerifiers.delete(name)) globalThis.localStorage?.removeItem(legacyKey(name));
    },
  };
  return createClient(url, key, {
    auth: {
      flowType: "pkce", detectSessionInUrl: false, autoRefreshToken: false,
      // Code recovery uses the SDK's memory storage. Legacy PKCE needs the
      // custom memory adapter to consume an existing verifier, with a separate
      // channel key so it cannot broadcast into ordinary sign-in.
      persistSession: legacyPkce, storageKey, storage,
    },
  });
}

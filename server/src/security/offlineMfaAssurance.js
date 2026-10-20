const currentClerkFactor = Symbol("offline-current-clerk-factor");
const recentClerkFactor = Symbol("offline-recent-clerk-factor");

// Only authentication middleware can attach these markers. Request bodies and
// browser state cannot assert an offline authority or recovery step-up.
export function markCurrentClerkFactor(auth, sessionId) {
  Object.defineProperty(auth, currentClerkFactor, { value: sessionId });
}

export function markRecentClerkFactor(auth, sessionId) {
  Object.defineProperty(auth, recentClerkFactor, { value: sessionId });
}

export function hasCurrentClerkFactor(auth, sessionId) {
  return Boolean(sessionId && auth?.[currentClerkFactor] === sessionId);
}

export function hasRecentClerkFactor(auth, sessionId) {
  return Boolean(sessionId && auth?.[recentClerkFactor] === sessionId);
}

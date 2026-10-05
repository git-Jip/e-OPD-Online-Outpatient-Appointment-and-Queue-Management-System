const restartGoogleAfterSignOutKey = "eopd_restart_google_after_signout";
const pendingGoogleSyncKey = "eopd_pending_google_sync_v2";
const googleReturnPathKey = "eopd_google_return_path";
const googleFlowMarkerMaxAgeMs = 10 * 60 * 1000;
const fallbackGoogleReturnPath = "/login";

function setGoogleFlowMarker(key) {
  window.sessionStorage.setItem(key, String(Date.now()));
}

function clearGoogleFlowMarker(key) {
  window.sessionStorage.removeItem(key);
}

function hasFreshGoogleFlowMarker(key) {
  const marker = window.sessionStorage.getItem(key);

  if (!marker) {
    return false;
  }

  const startedAt = Number(marker);
  const markerAge = Date.now() - startedAt;

  if (!Number.isFinite(startedAt) || markerAge > googleFlowMarkerMaxAgeMs) {
    clearGoogleFlowMarker(key);
    return false;
  }

  return true;
}

export function markGoogleRestartAfterSignOut() {
  setGoogleFlowMarker(restartGoogleAfterSignOutKey);
}

export function clearGoogleRestartAfterSignOut() {
  clearGoogleFlowMarker(restartGoogleAfterSignOutKey);
}

export function hasFreshGoogleRestartAfterSignOut() {
  return hasFreshGoogleFlowMarker(restartGoogleAfterSignOutKey);
}

export function markGoogleSyncPending() {
  setGoogleFlowMarker(pendingGoogleSyncKey);
}

export function clearGoogleSyncPending() {
  clearGoogleFlowMarker(pendingGoogleSyncKey);
}

export function hasFreshGoogleSyncPending() {
  return hasFreshGoogleFlowMarker(pendingGoogleSyncKey);
}

export function rememberGoogleReturnPath(returnPath) {
  window.sessionStorage.setItem(
    googleReturnPathKey,
    returnPath === "/signup" ? "/signup" : fallbackGoogleReturnPath,
  );
}

export function getGoogleReturnPath() {
  const returnPath = window.sessionStorage.getItem(googleReturnPathKey);
  return returnPath === "/signup" ? "/signup" : fallbackGoogleReturnPath;
}

export function getGoogleAuthMode() {
  return getGoogleReturnPath() === "/signup" ? "sign-up" : "sign-in";
}

export function clearGoogleReturnPath() {
  clearGoogleFlowMarker(googleReturnPathKey);
}

export function consumeGoogleReturnPath() {
  const returnPath = getGoogleReturnPath();
  clearGoogleReturnPath();

  return returnPath;
}

export function clearGoogleAuthFlow() {
  clearGoogleRestartAfterSignOut();
  clearGoogleSyncPending();
  clearGoogleReturnPath();
}

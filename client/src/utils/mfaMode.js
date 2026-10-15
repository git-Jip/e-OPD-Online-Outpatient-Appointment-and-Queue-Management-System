export function assertMatchingMfaMode(serverMode, clientMode) {
  if (serverMode === clientMode || (clientMode === "clerk" && !serverMode)) {
    return;
  }
  const error = new Error("Sign-in configuration is being updated. Please try again later.");
  error.code = "MFA_MODE_MISMATCH";
  throw error;
}

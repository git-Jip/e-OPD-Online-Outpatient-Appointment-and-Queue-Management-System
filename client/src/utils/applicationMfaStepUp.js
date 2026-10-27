// Keep the existing export for action callers; authorization uses the current session.
export async function retryAfterApplicationMfaStepUp({ action, args }) {
  return action(...args);
}

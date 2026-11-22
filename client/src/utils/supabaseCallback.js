const pendingCodeExchanges = new WeakMap();

function clearCallbackCredentials(browserWindow, clearFragment = false) {
  const { pathname, search, hash } = browserWindow.location;
  const query = new URLSearchParams(search);
  query.delete("code");
  query.delete("sb_flow_id");
  const remaining = query.toString();
  browserWindow.history.replaceState(browserWindow.history.state, "",
    `${pathname}${remaining ? `?${remaining}` : ""}${clearFragment ? "" : hash}`);
}

export async function acceptCodeSession(auth, browserWindow, code, flowId) {
  clearCallbackCredentials(browserWindow);
  if (!pendingCodeExchanges.has(auth)) pendingCodeExchanges.set(auth, new Map());
  const exchanges = pendingCodeExchanges.get(auth);
  if (!exchanges.has(code)) {
    const exchange = auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
      .finally(() => exchanges.delete(code));
    exchanges.set(code, exchange);
  }
  const { error } = await exchanges.get(code);
  if (error?.code === "pkce_code_verifier_not_found") {
    throw new Error("This account link is incomplete or expired. Return to sign in and try again in this browser.");
  }
  if (error) throw error;
}

export async function acceptFragmentSession(auth, browserWindow) {
  const fragment = new URLSearchParams(browserWindow.location.hash.replace(/^#/, ""));
  if (!fragment.has("access_token") && !fragment.has("error")) return false;
  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");
  const error = fragment.get("error_description") || fragment.get("error");
  clearCallbackCredentials(browserWindow, true);
  if (error) throw new Error(error);
  if (!accessToken || !refreshToken) throw new Error("This account link is incomplete or expired.");
  const { error: sessionError } = await auth.setSession({
    access_token: accessToken, refresh_token: refreshToken,
  });
  if (sessionError) throw sessionError;
  return true;
}

export async function acceptFragmentSession(auth, browserWindow) {
  const fragment = new URLSearchParams(browserWindow.location.hash.replace(/^#/, ""));
  if (!fragment.has("access_token") && !fragment.has("error")) return false;
  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");
  const error = fragment.get("error_description") || fragment.get("error");
  browserWindow.history.replaceState(browserWindow.history.state, "",
    `${browserWindow.location.pathname}${browserWindow.location.search}`);
  if (error) throw new Error(error);
  if (!accessToken || !refreshToken) throw new Error("This account link is incomplete or expired.");
  const { error: sessionError } = await auth.setSession({
    access_token: accessToken, refresh_token: refreshToken,
  });
  if (sessionError) throw sessionError;
  return true;
}

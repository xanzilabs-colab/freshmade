export function buildNativeOAuthCallbackPath(app: string, callback: URLSearchParams) {
  const params = new URLSearchParams();
  params.set("app", app);

  if (callback.get("app") !== app) {
    params.set("error", "invalid_app");
  } else {
    const code = callback.get("code");
    if (code) params.set("oauth_code", code);
    else params.set("error", callback.get("error") ?? "missing_code");
    if (app === "customer" && callback.get("intent") === "link") {
      params.set("intent", "link");
    }
  }

  return `/auth/native-oauth-callback?${params.toString()}`;
}

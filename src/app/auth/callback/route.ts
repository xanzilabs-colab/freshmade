import { NextRequest, NextResponse } from "next/server";
import {
  getGoogleOAuthAppFromCallbackPath,
  resolveGoogleOAuthApp,
  type GoogleOAuthApp,
} from "@/lib/supabase/google-oauth-destination";
import appConfig from "../../../../config/fetcha-apps.json";

type AppIntent = GoogleOAuthApp;

function callbackApp(request: NextRequest): AppIntent | null {
  return resolveGoogleOAuthApp(
    request.nextUrl.searchParams.get("app"),
    getGoogleOAuthAppFromCallbackPath(request.nextUrl.pathname)
      ?? request.cookies.get("fetcha-auth-app")?.value
      ?? null,
    request.nextUrl.hostname,
  );
}

function failurePath(app: AppIntent | null, retry = false) {
  const reason = retry ? "retry" : "failed";
  if (!app) return `/account/sign-in?oauth=${reason}`;
  if (app === "vendor") return `/vendor/login?oauth=${reason}`;
  if (app === "driver") return `/driver/login?oauth=${reason}`;
  return `/account/sign-in?oauth=${reason}`;
}

function clearPendingAuthAppCookie(request: NextRequest, response: NextResponse) {
  const cookieOptions = {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax" as const,
  };
  response.cookies.set("fetcha-auth-app", "", cookieOptions);
  response.cookies.set("fetcha-auth-app", "", { ...cookieOptions, domain: `.${appConfig.apexHost}` });
  response.cookies.set("fetcha-auth-native", "", cookieOptions);
  response.cookies.set("fetcha-auth-native", "", { ...cookieOptions, domain: `.${appConfig.apexHost}` });
  response.cookies.set("fetcha-auth-intent", "", cookieOptions);
  response.cookies.set("fetcha-auth-intent", "", { ...cookieOptions, domain: `.${appConfig.apexHost}` });
  return response;
}

function redirect(request: NextRequest, destination: URL) {
  return clearPendingAuthAppCookie(request, NextResponse.redirect(destination));
}

export async function GET(request: NextRequest) {
  const app = callbackApp(request);
  const nativeCallback = request.nextUrl.searchParams.get("native") === "1"
    || (request.nextUrl.hostname === appConfig.nativeAuthBootstrapHost
      && request.cookies.get("fetcha-auth-native")?.value === "1");

  if (nativeCallback) {
    const nativeApp = appConfig.androidApps.find((entry) => entry.role === app);
    if (!app || !nativeApp) return redirect(request, new URL(failurePath(app), request.url));
    const nativeCallback = new URL(`${nativeApp.oauthScheme}://auth/callback`);
    nativeCallback.searchParams.set("app", app);
    nativeCallback.searchParams.set("intent", request.nextUrl.searchParams.get("intent") === "link" ? "link" : "sign_in");
    const code = request.nextUrl.searchParams.get("code");
    const oauthError = request.nextUrl.searchParams.get("error");
    if (code) nativeCallback.searchParams.set("code", code);
    else nativeCallback.searchParams.set("error", oauthError ?? "missing_code");
    return redirect(request, nativeCallback);
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) return redirect(request, new URL(failurePath(app), request.url));

  const intent = request.nextUrl.searchParams.get("intent") === "link"
    || request.cookies.get("fetcha-auth-intent")?.value === "link"
    ? "link"
    : null;

  const completionUrl = new URL("/auth/google/complete", request.url);
  completionUrl.searchParams.set("code", code);
  if (app) completionUrl.searchParams.set("app", app);
  if (intent) completionUrl.searchParams.set("intent", intent);
  return redirect(request, completionUrl);
}

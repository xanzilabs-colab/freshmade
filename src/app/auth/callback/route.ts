import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import {
  getGoogleOAuthAppFromCallbackPath,
  getGoogleOAuthDestination,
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

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    if (error) {
      console.error("Sign-in callback code exchange failed.", {
        code: error.code,
        message: error.message,
        host: request.nextUrl.hostname,
        path: request.nextUrl.pathname,
        app,
        hasCodeVerifierCookie: request.cookies.getAll().some((cookie) => cookie.name.endsWith("-auth-token-code-verifier")),
        hasPendingAppCookie: Boolean(request.cookies.get("fetcha-auth-app")?.value),
      });
    }
    const retry = error?.code === "flow_state_not_found"
      || error?.code === "flow_state_expired"
      || error?.code === "pkce_code_verifier_not_found";
    return redirect(request, new URL(failurePath(app, retry), request.url));
  }

  const { data: profile, error: profileError } = await supabaseAdmin()
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("Could not load the sign-in account role.", profileError);
    return redirect(request, new URL(failurePath(app), request.url));
  }

  if (profile.role === "admin") {
    await supabase.auth.signOut();
    return redirect(request, new URL("/admin/login?oauth=disabled", request.url));
  }
  const resolvedApp = app ?? (profile.role === "vendor" || profile.role === "driver" ? profile.role : "customer");
  const intent = request.nextUrl.searchParams.get("intent") === "link"
    || request.cookies.get("fetcha-auth-intent")?.value === "link"
    ? "link"
    : null;
  const result = getGoogleOAuthDestination(resolvedApp, profile.role, intent);
  if (result.kind === "disabled") {
    await supabase.auth.signOut();
    return redirect(request, new URL("/admin/login?oauth=disabled", request.url));
  }
  if (result.kind === "forbidden") {
    await supabase.auth.signOut();
    return redirect(request, new URL(failurePath(app), request.url));
  }

  return redirect(request, new URL(result.destination, request.url));
}

import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import { getGoogleOAuthDestination, type GoogleOAuthApp } from "@/lib/supabase/google-oauth-destination";
import appConfig from "../../../../config/fetcha-apps.json";

type AppIntent = GoogleOAuthApp;

function callbackApp(request: NextRequest): AppIntent | null {
  const requested = request.nextUrl.searchParams.get("app");
  if (requested === "customer" || requested === "vendor" || requested === "driver") return requested;
  const host = request.nextUrl.hostname.toLowerCase();
  const hostApp = appConfig.androidApps.find((entry) => entry.host === host);
  if (hostApp?.role === "customer" || hostApp?.role === "vendor" || hostApp?.role === "driver") return hostApp.role;
  if (host === appConfig.apexHost || host === appConfig.wwwHost) return "customer";
  return null;
}

function failurePath(app: AppIntent, retry = false) {
  const reason = retry ? "retry" : "failed";
  if (app === "vendor") return `/vendor/login?oauth=${reason}`;
  if (app === "driver") return `/driver/login?oauth=${reason}`;
  return `/account/sign-in?oauth=${reason}`;
}

export async function GET(request: NextRequest) {
  const app = callbackApp(request);
  if (!app) return NextResponse.redirect(new URL("/account/sign-in?oauth=failed", request.url));

  if (request.nextUrl.searchParams.get("native") === "1") {
    const nativeApp = appConfig.androidApps.find((entry) => entry.role === app);
    if (!nativeApp) return NextResponse.redirect(new URL(failurePath(app), request.url));
    const nativeCallback = new URL(`${nativeApp.oauthScheme}://auth/callback`);
    nativeCallback.searchParams.set("app", app);
    nativeCallback.searchParams.set("intent", request.nextUrl.searchParams.get("intent") === "link" ? "link" : "sign_in");
    const code = request.nextUrl.searchParams.get("code");
    const oauthError = request.nextUrl.searchParams.get("error");
    if (code) nativeCallback.searchParams.set("code", code);
    else nativeCallback.searchParams.set("error", oauthError ?? "missing_code");
    return NextResponse.redirect(nativeCallback);
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL(failurePath(app), request.url));

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    if (error) console.error("Sign-in callback code exchange failed.", { code: error.code, message: error.message });
    const retry = error?.code === "flow_state_not_found" || error?.code === "flow_state_expired";
    return NextResponse.redirect(new URL(failurePath(app, retry), request.url));
  }

  const { data: profile, error: profileError } = await supabaseAdmin()
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("Could not load the sign-in account role.", profileError);
    return NextResponse.redirect(new URL(failurePath(app), request.url));
  }

  const result = getGoogleOAuthDestination(app, profile.role, request.nextUrl.searchParams.get("intent"));
  if (result.kind === "disabled") {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/admin/login?oauth=disabled", request.url));
  }
  if (result.kind === "forbidden") {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL(failurePath(app), request.url));
  }

  return NextResponse.redirect(new URL(result.destination, request.url));
}

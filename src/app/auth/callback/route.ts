import { NextRequest, NextResponse } from "next/server";
import {
  getGoogleOAuthDestination,
  getGoogleOAuthAppFromCallbackPath,
  resolveGoogleOAuthApp,
  type GoogleOAuthApp,
} from "@/lib/supabase/google-oauth-destination";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import appConfig from "../../../../config/fetcha-apps.json";

type AppIntent = GoogleOAuthApp;

function callbackApp(request: NextRequest): AppIntent | null {
  const pathApp = getGoogleOAuthAppFromCallbackPath(request.nextUrl.pathname);
  return resolveGoogleOAuthApp(
    pathApp ?? request.nextUrl.searchParams.get("app"),
    request.cookies.get("fetcha-auth-app")?.value ?? null,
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

async function redirectAuthenticatedUser(
  request: NextRequest,
  supabase: Awaited<ReturnType<typeof supabaseServer>>,
  app: AppIntent | null,
  userId: string,
  intent: string | null,
) {
  const { data: profile, error: profileError } = await supabaseAdmin()
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("Could not load the account role after Google OAuth.", {
      app,
      code: profileError?.code ?? "missing_profile",
    });
    return redirect(request, new URL(failurePath(app), request.url));
  }

  const destinationApp = app
    ?? (profile.role === "vendor" || profile.role === "driver" ? profile.role : "customer");
  const result = getGoogleOAuthDestination(destinationApp, profile.role, intent);
  if (result.kind !== "success") {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) console.error("Could not sign out after rejected Google OAuth callback.", signOutError);
    return redirect(request, new URL(failurePath(destinationApp), request.url));
  }

  return redirect(request, new URL(result.destination, request.url));
}

async function completeWebCallback(
  request: NextRequest,
  supabase: Awaited<ReturnType<typeof supabaseServer>>,
  app: AppIntent | null,
  code: string,
  intent: string | null,
) {
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    console.error("Google OAuth code exchange failed.", {
      app,
      code: exchangeError.code ?? "unknown",
    });
    return redirect(request, new URL(failurePath(app, true), request.url));
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    console.error("Google OAuth session was not available after code exchange.", {
      app,
      code: userError?.code ?? "missing_user",
    });
    return redirect(request, new URL(failurePath(app, true), request.url));
  }

  return redirectAuthenticatedUser(request, supabase, app, user.id, intent);
}

export async function GET(request: NextRequest) {
  const app = callbackApp(request);
  const intent = request.nextUrl.searchParams.get("intent") === "link" ? "link" : null;
  const supabase = await supabaseServer();
  const { data: { user }, error: sessionError } = await supabase.auth.getUser();
  if (sessionError && sessionError.code !== "session_not_found") {
    console.error("Could not check for an existing Google OAuth session.", {
      app,
      code: sessionError.code ?? "unknown",
    });
  }
  const code = request.nextUrl.searchParams.get("code");

  if (user && intent !== "link") {
    return redirectAuthenticatedUser(request, supabase, app, user.id, null);
  }
  if (!code) {
    if (user) return redirectAuthenticatedUser(request, supabase, app, user.id, null);
    return redirect(request, new URL(failurePath(app), request.url));
  }

  return completeWebCallback(request, supabase, app, code, intent);
}

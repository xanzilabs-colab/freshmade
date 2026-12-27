import { NextRequest, NextResponse } from "next/server";
import appConfig from "../../../../../config/fetcha-apps.json";

const authApps = ["customer", "vendor", "driver"] as const;

export async function GET(request: NextRequest) {
  const requestedApp = request.nextUrl.searchParams.get("app");
  const app = authApps.find((candidate) => candidate === requestedApp);
  const rawAuthorizeUrl = request.nextUrl.searchParams.get("authorize_url");
  if (!app || !rawAuthorizeUrl) {
    return NextResponse.json({ error: "Invalid native sign-in request." }, { status: 400 });
  }

  const appEntry = appConfig.androidApps.find((entry) => entry.role === app);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!appEntry || !supabaseUrl) {
    return NextResponse.json({ error: "Native sign-in is not configured." }, { status: 503 });
  }

  let authorizeUrl: URL;
  let callbackUrl: URL;
  try {
    authorizeUrl = new URL(rawAuthorizeUrl);
    const rawCallbackUrl = authorizeUrl.searchParams.get("redirect_to");
    if (!rawCallbackUrl) throw new Error("Missing callback URL.");
    callbackUrl = new URL(rawCallbackUrl);
  } catch {
    return NextResponse.json({ error: "Invalid native sign-in URL." }, { status: 400 });
  }

  const supabaseOrigin = new URL(supabaseUrl);
  const expectedAuthorizePath = `${supabaseOrigin.pathname.replace(/\/$/, "")}/auth/v1/authorize`;
  if (authorizeUrl.origin !== supabaseOrigin.origin
    || authorizeUrl.pathname !== expectedAuthorizePath
    || authorizeUrl.searchParams.get("provider") !== "google"
    || callbackUrl.origin !== `https://${appEntry.host}`
    || callbackUrl.pathname !== `/auth/callback/${app}`
    || callbackUrl.searchParams.get("app") !== app
    || callbackUrl.searchParams.get("native") !== "1") {
    return NextResponse.json({ error: "Native sign-in URL does not match this app." }, { status: 400 });
  }

  const response = NextResponse.redirect(authorizeUrl);
  const cookieOptions = {
    path: "/",
    maxAge: 600,
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax" as const,
  };
  response.cookies.set("fetcha-auth-app", app, cookieOptions);
  response.cookies.set("fetcha-auth-native", "1", cookieOptions);
  if (callbackUrl.searchParams.get("intent") === "link") {
    response.cookies.set("fetcha-auth-intent", "link", cookieOptions);
  } else {
    response.cookies.set("fetcha-auth-intent", "", { ...cookieOptions, maxAge: 0 });
  }
  return response;
}

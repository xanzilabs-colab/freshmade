import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

type AppIntent = "customer" | "vendor" | "driver";

function failurePath(app: AppIntent, retry = false) {
  const reason = retry ? "retry" : "failed";
  if (app === "vendor") return `/vendor/login?oauth=${reason}`;
  if (app === "driver") return `/driver/login?oauth=${reason}`;
  return `/account/sign-in?oauth=${reason}`;
}

export async function GET(request: NextRequest) {
  const app = request.nextUrl.searchParams.get("app");
  if (app !== "customer" && app !== "vendor" && app !== "driver") {
    return NextResponse.redirect(new URL("/?oauth=failed", request.url));
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL(failurePath(app), request.url));

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    if (error) console.error("Google OAuth code exchange failed.", { code: error.code, message: error.message });
    const retry = error?.code === "flow_state_not_found" || error?.code === "flow_state_expired";
    return NextResponse.redirect(new URL(failurePath(app, retry), request.url));
  }

  const { data: profile, error: profileError } = await supabaseAdmin()
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("Could not load Google OAuth account role.", profileError);
    return NextResponse.redirect(new URL(failurePath(app), request.url));
  }

  if (profile.role === "admin") {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/admin/login?oauth=disabled", request.url));
  }
  if (profile.role !== app && profile.role !== "customer") {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL(failurePath(app), request.url));
  }

  const destination = profile.role === "vendor"
    ? "/vendor"
    : profile.role === "driver"
      ? "/driver"
      : app === "customer" && request.nextUrl.searchParams.get("intent") === "link"
        ? "/account/profile"
      : app === "vendor"
        ? "/vendor/google-signup"
        : app === "driver"
          ? "/driver/apply"
          : "/orders";
  return NextResponse.redirect(new URL(destination, request.url));
}

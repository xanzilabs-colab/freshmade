import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseCookieOptions } from "@/lib/supabase/cookie-options";
import { fetchWithTimeout } from "@/lib/supabase/fetch-with-timeout";

const protectedApps = ["vendor", "driver", "admin"] as const;

export async function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0].toLowerCase();
  const portalHosts = [
    { app: "vendor", host: process.env.VENDOR_APP_HOST?.toLowerCase() },
    { app: "driver", host: process.env.DRIVER_APP_HOST?.toLowerCase() },
    { app: "admin", host: process.env.ADMIN_APP_HOST?.toLowerCase() },
  ];
  const portal = portalHosts.find((item) => item.host && item.host === host);
  const originalPath = request.nextUrl.pathname;
  const orderHost = process.env.ORDER_APP_HOST?.toLowerCase();
  const path = orderHost && orderHost === host && originalPath === "/"
    ? "/order"
    : portal && originalPath !== "/auth/callback" && !originalPath.startsWith(`/${portal.app}`) && !originalPath.startsWith("/api/")
      ? `/${portal.app}${originalPath === "/" ? "" : originalPath}`
      : originalPath;
  const rewriteUrl = path === originalPath ? null : new URL(`${path}${request.nextUrl.search}`, request.url);
  const app = protectedApps.find((name) => path === `/${name}` || path.startsWith(`/${name}/`));
  if (!app) return rewriteUrl ? NextResponse.rewrite(rewriteUrl) : NextResponse.next();

  const isPublicDemo = app === "vendor" && path === "/vendor/demo/18000000-0000-4000-8000-000000000001";
  const isOnboarding = (app === "vendor" && path === "/vendor/google-signup")
    || (app === "driver" && path === "/driver/apply");
  const isPublic = path === `/${app}/login` || path.startsWith(`/${app}/claim/`) || isPublicDemo;
  if (isPublic) return rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return rewriteUrl ? NextResponse.rewrite(rewriteUrl) : NextResponse.next();

  let response = rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookieOptions: supabaseCookieOptions,
    global: { fetch: fetchWithTimeout },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies: { name: string; value: string; options: CookieOptions }[]) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) return new NextResponse("Authentication is temporarily unavailable. Please try again.", { status: 503 });
  if (!user) return NextResponse.redirect(new URL(`/${app}/login`, request.url));
  const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (profileError) return new NextResponse("Account access is temporarily unavailable. Please try again.", { status: 503 });
  if (isOnboarding) {
    if (profile?.role === "customer") return response;
    if (profile?.role === app) return NextResponse.redirect(new URL(`/${app}`, request.url));
  }
  if (profile?.role !== app) return NextResponse.redirect(new URL(`/${app}/login`, request.url));
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|robots.txt|.*\\.(?:png|jpg|jpeg|svg|webp|webmanifest|apk)$).*)"],
};

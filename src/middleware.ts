import { NextResponse, type NextRequest } from "next/server";

const protectedApps = ["vendor", "driver", "admin"] as const;
const protectedPrefixes = [
  "/profile",
  "/orders",
  "/checkout",
  "/wallet",
  "/vendor/dashboard",
  "/driver",
];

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
  const isProtectedPrefix = protectedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!protectedApps.find((name) => path === `/${name}` || path.startsWith(`/${name}/`)) && isProtectedPrefix) {
    const hasSessionCookie = request.cookies
      .getAll()
      .some((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"));
    if (!hasSessionCookie) {
      const signInUrl = new URL("/sign-in", request.url);
      signInUrl.searchParams.set("next", path);
      return NextResponse.redirect(signInUrl);
    }
  }
  const app = protectedApps.find((name) => path === `/${name}` || path.startsWith(`/${name}/`));
  if (!app) return rewriteUrl ? NextResponse.rewrite(rewriteUrl) : NextResponse.next();

  const isPublicDemo = app === "vendor" && path === "/vendor/demo/18000000-0000-4000-8000-000000000001";
  const isPublic = path === `/${app}/login`
    || path.startsWith(`/${app}/claim/`)
    || isPublicDemo
    || (app === "vendor" && path === "/vendor/google-signup")
    || (app === "driver" && path === "/driver/apply");
  if (isPublic) return rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });

  const hasSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"));
  if (!hasSessionCookie) return NextResponse.redirect(new URL(`/${app}/login`, request.url));
  return rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|robots.txt|.*\\.(?:png|jpg|jpeg|svg|webp|webmanifest|apk)$).*)"],
};

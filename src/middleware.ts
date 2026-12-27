import { NextResponse, type NextRequest } from "next/server";
import appConfig from "../config/fetcha-apps.json";
import { isSupabaseSessionCookie } from "./lib/supabase/cookie-options";
import { getNativeAppForPath, getNativeAppForRequest } from "./lib/native-app-routing";

const protectedApps = ["vendor", "driver", "admin"] as const;
const protectedPrefixes = [
  "/profile",
  "/orders",
  "/checkout",
  "/wallet",
  "/vendor/dashboard",
  "/driver",
];

function hasSessionCookie(request: NextRequest) {
  return request.cookies.getAll().some((cookie) => isSupabaseSessionCookie(cookie.name));
}

function clearLegacySharedCookies(request: NextRequest, response: NextResponse) {
  const host = request.nextUrl.hostname.toLowerCase();
  if (host !== appConfig.apexHost && !host.endsWith(`.${appConfig.apexHost}`)) return response;

  for (const cookie of request.cookies.getAll()) {
    if (!isSupabaseSessionCookie(cookie.name)) continue;
    response.cookies.set(cookie.name, "", {
      domain: `.${appConfig.apexHost}`,
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      secure: true,
      sameSite: "lax",
    });
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const host = request.nextUrl.hostname.toLowerCase();
  const originalPath = request.nextUrl.pathname;
  const pendingAuthApp = request.cookies.get("fetcha-auth-app")?.value;
  const pendingAuthNative = request.cookies.get("fetcha-auth-native")?.value === "1";
  if (originalPath === "/" && (request.nextUrl.searchParams.has("code") || request.nextUrl.searchParams.has("error"))) {
    const callbackUrl = new URL("/auth/callback", request.url);
    callbackUrl.search = request.nextUrl.search;
    const app = pendingAuthApp === "customer" || pendingAuthApp === "vendor" || pendingAuthApp === "driver"
      ? pendingAuthApp
      : undefined;
    if (app) callbackUrl.searchParams.set("app", app);
    if (pendingAuthNative) callbackUrl.searchParams.set("native", "1");
    if (request.cookies.get("fetcha-auth-intent")?.value === "link") {
      callbackUrl.searchParams.set("intent", "link");
    }
    return clearLegacySharedCookies(request, NextResponse.rewrite(callbackUrl, { request }));
  }

  if (host === appConfig.wwwHost) {
    return clearLegacySharedCookies(request, NextResponse.redirect(new URL(`https://${appConfig.apexHost}${request.nextUrl.pathname}${request.nextUrl.search}`, request.url), 308));
  }
  if (host === appConfig.apexHost && originalPath === "/support") {
    return clearLegacySharedCookies(request, NextResponse.redirect(new URL(`/#${appConfig.supportPath}`, request.url), 308));
  }

  const appHost = appConfig.androidApps.find((app) => app.host === host);
  const portal = appConfig.portalHosts.find((item) => item.host === host);
  const routePrefix = portal?.routePrefix;
  const alreadyPrefixed = routePrefix && (originalPath === routePrefix || originalPath.startsWith(`${routePrefix}/`));
  const path = routePrefix && !alreadyPrefixed && !originalPath.startsWith("/api/") && !originalPath.startsWith("/auth/")
    ? `${routePrefix}${originalPath === "/" ? "" : originalPath}`
    : appHost && originalPath === "/"
      ? appHost.startPath
      : originalPath;
  const rewriteUrl = path === originalPath ? null : new URL(`${path}${request.nextUrl.search}`, request.url);
  const nativeApp = getNativeAppForRequest(host, request.headers.get("user-agent"));
  const sharedNativePath = originalPath.startsWith("/api/")
    || originalPath.startsWith("/auth/")
    || originalPath.startsWith("/_next/")
    || originalPath.startsWith("/.well-known/");
  const deniedNativePath = nativeApp && !sharedNativePath && (
    originalPath === "/admin" || originalPath.startsWith("/admin/")
    || (nativeApp.role === "customer" && (
      originalPath === "/vendor" || originalPath.startsWith("/vendor/")
      || originalPath === "/driver" || originalPath.startsWith("/driver/")
    ))
    || (nativeApp.role === "vendor" && (
      originalPath === "/driver" || originalPath.startsWith("/driver/")
      || originalPath === "/order" || originalPath.startsWith("/order/")
      || originalPath === "/account" || originalPath.startsWith("/account/")
    ))
    || (nativeApp.role === "driver" && (
      originalPath === "/vendor" || originalPath.startsWith("/vendor/")
      || originalPath === "/order" || originalPath.startsWith("/order/")
      || originalPath === "/account" || originalPath.startsWith("/account/")
    ))
  );
  if (deniedNativePath && nativeApp) {
    const targetApp = getNativeAppForPath(path, nativeApp);
    return clearLegacySharedCookies(request, NextResponse.redirect(new URL(targetApp.startPath, `https://${targetApp.host}`)));
  }

  const isProtectedPrefix = protectedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!protectedApps.find((name) => path === `/${name}` || path.startsWith(`/${name}/`)) && isProtectedPrefix) {
    if (!hasSessionCookie(request)) {
      const signInUrl = new URL("/account/sign-in", request.url);
      signInUrl.searchParams.set("next", path);
      return clearLegacySharedCookies(request, NextResponse.redirect(signInUrl));
    }
  }
  const app = protectedApps.find((name) => path === `/${name}` || path.startsWith(`/${name}/`));
  if (!app) return clearLegacySharedCookies(request, rewriteUrl ? NextResponse.rewrite(rewriteUrl) : NextResponse.next());

  const isPublicDemo = app === "vendor" && path === "/vendor/demo/18000000-0000-4000-8000-000000000001";
  const isPublic = path === `/${app}/login`
    || path.startsWith(`/${app}/claim/`)
    || isPublicDemo
    || (app === "vendor" && path === "/vendor/google-signup")
    || (app === "driver" && path === "/driver/apply");
  if (isPublic) return clearLegacySharedCookies(request, rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request }));

  if (!hasSessionCookie(request)) return clearLegacySharedCookies(request, NextResponse.redirect(new URL(`/${app}/login`, request.url)));
  return clearLegacySharedCookies(request, rewriteUrl ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request }));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|\\.well-known|favicon.ico|sw.js|robots.txt|.*\\.(?:avif|css|eot|gif|ico|jpeg|jpg|js|json|map|mjs|mp3|mp4|otf|pdf|png|svg|ttf|txt|webm|webmanifest|webp|woff2?|xml|zip|apk)$).*)"],
};

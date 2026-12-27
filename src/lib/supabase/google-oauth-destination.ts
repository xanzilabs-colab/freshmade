import appConfig from "../../../config/fetcha-apps.json";

export type GoogleOAuthApp = "customer" | "vendor" | "driver";

function isGoogleOAuthApp(value: string | null | undefined): value is GoogleOAuthApp {
  return value === "customer" || value === "vendor" || value === "driver";
}

export function resolveGoogleOAuthApp(
  requested: string | null,
  pending: string | null,
  hostname: string,
): GoogleOAuthApp | null {
  if (isGoogleOAuthApp(requested)) return requested;
  if (isGoogleOAuthApp(pending)) return pending;

  const host = hostname.toLowerCase();
  const hostApp = appConfig.androidApps.find((entry) => entry.host === host);
  if (isGoogleOAuthApp(hostApp?.role)) return hostApp.role;
  if (host === appConfig.apexHost || host === appConfig.wwwHost) return "customer";
  return null;
}

export function getGoogleOAuthAppFromCallbackPath(pathname: string): GoogleOAuthApp | null {
  const match = pathname.match(/^\/auth\/callback\/(customer|vendor|driver)$/);
  return isGoogleOAuthApp(match?.[1]) ? match[1] : null;
}

export type GoogleOAuthDestination =
  | { kind: "disabled" }
  | { kind: "forbidden" }
  | { kind: "success"; destination: string };

export function getGoogleOAuthDestination(
  app: GoogleOAuthApp,
  role: string,
  intent?: string | null,
): GoogleOAuthDestination {
  if (role === "admin") return { kind: "disabled" };
  if (role !== app && role !== "customer") return { kind: "forbidden" };

  const destination = role === "vendor"
    ? "/vendor"
    : role === "driver"
      ? "/driver"
      : app === "customer" && intent === "link"
        ? "/account/profile"
        : app === "vendor"
          ? "/vendor/google-signup"
          : app === "driver"
            ? "/driver/apply"
            : "/order";
  return { kind: "success", destination };
}

import appConfig from "../../config/fetcha-apps.json";

function portalUrl(role: "customer" | "vendor" | "driver" | "admin", path: string) {
  const host = role === "customer"
    ? appConfig.androidApps.find((app) => app.role === role)?.host
    : appConfig.portalHosts.find((portal) => portal.role === role)?.host;
  if (!host) throw new Error(`The Fetcha ${role} hostname is missing from app configuration.`);
  return new URL(path, `https://${host}`).toString();
}

export function publicAppUrl(path: string) {
  return new URL(path, `https://${appConfig.apexHost}`).toString();
}

export function publicDriverUrl(path: string) {
  return portalUrl("driver", path);
}

export function publicAdminUrl(path: string) {
  return portalUrl("admin", path);
}

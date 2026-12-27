import appConfig from "../../config/fetcha-apps.json";

export type NativeAppConfig = typeof appConfig.androidApps[number];

export function getNativeAppForRequest(hostname: string, userAgent: string | null): NativeAppConfig | undefined {
  const host = hostname.toLowerCase();
  return appConfig.androidApps.find((app) => app.host === host)
    ?? appConfig.androidApps.find((app) => userAgent?.includes(app.userAgent));
}

export function getNativeAppForPath(path: string, currentApp: NativeAppConfig): NativeAppConfig {
  return appConfig.androidApps.find((app) => path === app.routePrefix || path.startsWith(`${app.routePrefix}/`))
    ?? currentApp;
}

import type { CapacitorConfig } from "@capacitor/cli";
import appConfig from "./config/fetcha-apps.json";

const customerApp = appConfig.androidApps.find((app) => app.role === "customer");
if (!customerApp) throw new Error("Customer Android app configuration is missing.");
const config: CapacitorConfig = {
  appId: customerApp.applicationId,
  appName: customerApp.name,
  webDir: "public",
  server: { url: `https://${customerApp.host}${customerApp.startPath}`, cleartext: false },
  android: {
    allowMixedContent: false,
    appendUserAgent: customerApp.userAgent,
    adjustMarginsForEdgeToEdge: "auto",
  },
  plugins: {
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
    },
  },
};

export default config;

import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "co.za.freshamade.app",
  appName: "Freshamade",
  webDir: "public",
  server: { url: "https://freshamade.co.za", cleartext: false },
  android: { allowMixedContent: false },
};

export default config;

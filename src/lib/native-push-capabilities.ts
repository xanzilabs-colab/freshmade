"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

type NativePushCapabilities = {
  check: () => Promise<{ firebaseMessagingConfigured: boolean }>;
};

const nativePushCapabilities = registerPlugin<NativePushCapabilities>("NativePushCapabilities");

export async function isNativeFirebaseMessagingConfigured() {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("NativePushCapabilities")) return false;
  try {
    const capabilities = await nativePushCapabilities.check();
    return capabilities.firebaseMessagingConfigured === true;
  } catch (error) {
    console.error("Could not verify this app's native Firebase configuration.", error);
    return false;
  }
}

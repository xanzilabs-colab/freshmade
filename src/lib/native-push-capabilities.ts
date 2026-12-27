"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

type NativePushCapabilities = {
  check: () => Promise<{ firebaseMessagingConfigured: boolean }>;
};

const nativePushCapabilities = registerPlugin<NativePushCapabilities>("NativePushCapabilities");

export type NativeFirebaseMessagingStatus =
  | "configured"
  | "missing_android_config"
  | "plugin_unavailable"
  | "not_native"
  | "check_failed";

export function nativeFirebaseMessagingSetupMessage(status: NativeFirebaseMessagingStatus) {
  if (status === "missing_android_config") {
    return "This installed app build is missing its matching Firebase Android configuration. Update or rebuild the app with its flavor-specific google-services.json.";
  }
  if (status === "plugin_unavailable") {
    return "This installed app version is outdated. Install the latest Fetcha app to enable push notifications.";
  }
  if (status === "check_failed") {
    return "This app could not verify its Firebase setup. Update the app and try again.";
  }
  if (status === "not_native") return "Native push notifications are only available in the installed Fetcha app.";
  return "";
}

export async function getNativeFirebaseMessagingStatus(): Promise<NativeFirebaseMessagingStatus> {
  if (!Capacitor.isNativePlatform()) return "not_native";
  if (!Capacitor.isPluginAvailable("NativePushCapabilities")) return "plugin_unavailable";
  try {
    const capabilities = await nativePushCapabilities.check();
    return capabilities.firebaseMessagingConfigured ? "configured" : "missing_android_config";
  } catch (error) {
    console.error("Could not verify this app's native Firebase configuration.", error);
    return "check_failed";
  }
}

export async function isNativeFirebaseMessagingConfigured() {
  return (await getNativeFirebaseMessagingStatus()) === "configured";
}

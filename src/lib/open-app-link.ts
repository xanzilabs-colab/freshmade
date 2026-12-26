"use client";

import { AppLauncher } from "@capacitor/app-launcher";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

export async function openAppLink(url: string) {
  if (!Capacitor.isNativePlatform()) {
    window.location.assign(url);
    return;
  }

  try {
    const result = await AppLauncher.openUrl({ url });
    if (!result.completed) await Browser.open({ url });
  } catch (error) {
    console.error("Could not open the Fetcha app link with the system launcher.", error);
    await Browser.open({ url });
  }
}

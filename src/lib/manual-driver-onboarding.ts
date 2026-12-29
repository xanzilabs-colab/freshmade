import "server-only";
import { sendWa } from "@/lib/wa/send";
import { manualDriverOnboardingMessage } from "@/lib/manual-driver-auth";

const MANUAL_DRIVER_ONBOARDING_TEMPLATE = "manual_driver_onboarding_v3";

export async function sendManualDriverOnboarding(phone: string, fullName: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to send the driver profile link.");
  const profileUrl = new URL("/driver/account", appUrl).toString();
  await sendWa(
    phone,
    { type: "text", body: manualDriverOnboardingMessage(fullName, profileUrl) },
    { name: MANUAL_DRIVER_ONBOARDING_TEMPLATE, vars: [fullName, profileUrl] },
    undefined,
    { templateFirst: true },
  );
}

import "server-only";
import { sendWa } from "@/lib/wa/send";
import { manualDriverOnboardingMessage } from "@/lib/manual-driver-auth";
import { publicDriverUrl } from "@/lib/public-app-url";

const MANUAL_DRIVER_ONBOARDING_TEMPLATE = "manual_driver_onboarding_v3";

export async function sendManualDriverOnboarding(phone: string, fullName: string) {
  const profileUrl = publicDriverUrl("/driver/account");
  await sendWa(
    phone,
    { type: "text", body: manualDriverOnboardingMessage(fullName, profileUrl) },
    { name: MANUAL_DRIVER_ONBOARDING_TEMPLATE, vars: [fullName, profileUrl] },
    undefined,
    { templateFirst: true },
  );
}

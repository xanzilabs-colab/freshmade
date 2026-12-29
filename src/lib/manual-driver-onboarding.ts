import "server-only";
import { sendWa } from "@/lib/wa/send";
import { manualDriverWelcomeMessage } from "@/lib/manual-driver-auth";

export async function sendManualDriverOnboarding(phone: string, fullName: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) throw new Error("NEXT_PUBLIC_APP_URL is required to send the driver login link.");
  const loginUrl = new URL("/driver/login", appUrl).toString();
  const templateName = process.env.WHATSAPP_MANUAL_DRIVER_ONBOARDING_TEMPLATE?.trim() || "manual_driver_onboarding";
  await sendWa(
    phone,
    { type: "text", body: manualDriverWelcomeMessage(fullName, loginUrl) },
    { name: templateName, vars: [fullName, loginUrl] },
    undefined,
    { templateFirst: true },
  );
}

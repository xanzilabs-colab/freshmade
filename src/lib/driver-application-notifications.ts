import "server-only";
import { HttpError } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";
import { sendWa } from "@/lib/wa/send";

type Decision = "approve" | "reject";

export async function notifyDriverApplicationDecision(
  phone: string,
  fullName: string,
  decision: Decision,
) {
  const issues: string[] = [];
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const profileUrl = appUrl ? new URL("/driver/account", appUrl).toString() : "";
  const approved = decision === "approve";
  const template = approved
    ? { name: "driver_application_approved_v1", vars: [fullName, profileUrl] }
    : { name: "driver_application_rejected_v1", vars: [fullName] };
  const message = approved
    ? `Hi ${fullName}, Fetcha has approved your driver application. Continue your driver profile at ${profileUrl} to complete setup.`
    : `Hi ${fullName}, Fetcha has reviewed your driver application and cannot approve it right now. Contact Fetcha support if you have questions.`;

  if (approved && !appUrl) {
    issues.push("The approval notice could not be sent because the driver profile URL is not configured.");
  } else {
    try {
      await sendWa(phone, { type: "text", body: message }, template, undefined, { templateFirst: true });
    } catch (error) {
      console.error("Driver application decision WhatsApp message could not be sent.", {
        phone,
        decision,
        error: error instanceof Error ? error.message : String(error),
      });
      const templateName = template.name;
      issues.push(error instanceof HttpError && error.code === "whatsapp_template_unavailable"
        ? `Approve the Utility template ${templateName} in Zernio, then resend the application update.`
        : "The application decision WhatsApp message could not be sent; use Resend or contact the driver.");
    }
  }

  if (approved) {
    try {
      await sendLoginCode(phone, "driver");
    } catch (error) {
      console.error("Approved driver sign-in code could not be sent.", {
        phone,
        error: error instanceof Error ? error.message : String(error),
      });
      issues.push("The approval was saved, but the sign-in code could not be sent.");
    }
  }
  return issues;
}

import "server-only";
import { HttpError, toResponse } from "./errors";
import { e164ToWaDigits, normalizePhone } from "./phone";
import { getSettings } from "./settings";

async function getBusinessNumber() {
  const configuredNumber = process.env.WHATSAPP_BUSINESS_NUMBER;
  const configuredValue = configuredNumber?.trim();
  const internationalValue = configuredValue && !configuredValue.startsWith("+") && configuredValue.startsWith("27")
    ? `+${configuredValue}`
    : configuredValue;
  const configuredPhone = internationalValue ? normalizePhone(internationalValue) : null;
  if (configuredPhone) return configuredPhone;

  try {
    const settings = await getSettings();
    return typeof settings.support_whatsapp_e164 === "string"
      ? normalizePhone(settings.support_whatsapp_e164)
      : null;
  } catch (error) {
    console.error("Could not load the configured Fetcha WhatsApp number.", error);
    throw new HttpError(503, "WhatsApp login is temporarily unavailable. Please contact support.");
  }
}

export async function toWhatsAppWindowResponse(error: unknown, message: string) {
  if (!(error instanceof HttpError) || !error.code?.startsWith("whatsapp_window_closed")) {
    return toResponse(error);
  }

  const phone = await getBusinessNumber();
  if (!phone) {
    console.error("WhatsApp window fallback has no configured business number.");
    throw new HttpError(503, "WhatsApp login is temporarily unavailable. Please contact support.");
  }
  const destination = e164ToWaDigits(phone);
  const whatsappUrl = `https://wa.me/${destination}?text=${encodeURIComponent(message)}`;
  return Response.json(
    { error: error.message, code: error.code, whatsappUrl },
    { status: error.status, headers: { "Cache-Control": "no-store" } },
  );
}

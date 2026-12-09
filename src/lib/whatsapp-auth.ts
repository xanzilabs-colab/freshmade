import { HttpError } from "@/lib/errors";

export const whatsappAuthEnabled = process.env.NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED === "true";

export function isWhatsAppAuthEnabled() {
  return process.env.NEXT_PUBLIC_WHATSAPP_AUTH_ENABLED === "true";
}

export function requireWhatsAppAuth() {
  if (!isWhatsAppAuthEnabled()) {
    throw new HttpError(503, "WhatsApp verification is temporarily unavailable. Please use Google sign-in or try again later.");
  }
}

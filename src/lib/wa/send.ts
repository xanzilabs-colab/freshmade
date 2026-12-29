import "server-only";
import { HttpError } from "../errors";
import { supabaseAdmin } from "../supabase/admin";
import { zernioProvider } from "./zernio";
import type { WaOut } from "./types";

const WINDOW_MS = 24 * 60 * 60 * 1000;

function needsTemplateFallback(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /\b131047\b|24[\s-]?hour|no zernio conversation is open|(?:session|conversation|messaging).{0,40}(?:window|expired|closed)|(?:window|conversation).{0,40}(?:expired|closed|ended|not found)/i.test(message);
}

function templateUnavailable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /approved whatsapp template|template[_ ]lookup|template.{0,30}(?:not found|unavailable)/i.test(message);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function sendWa(
  phone: string,
  message: WaOut,
  template?: { name: string; vars: string[] },
  idempotencyKey?: string,
  options: { fallbackOnAnySendError?: boolean; templateFirst?: boolean } = {},
) {
  const { data: contact, error } = await supabaseAdmin().from("wa_contacts")
    .select("last_inbound_at,conversation_id").eq("phone_e164", phone).maybeSingle();
  if (error) throw error;
  const inboundAt = contact?.last_inbound_at ? Date.parse(contact.last_inbound_at) : Number.NaN;
  const inboundAge = Date.now() - inboundAt;
  const windowOpen = Number.isFinite(inboundAt) && inboundAge >= 0 && inboundAge < WINDOW_MS;
  if (template && options.templateFirst) {
    try {
      return await zernioProvider.sendTemplate(
        phone,
        { name: template.name, lang: "en", vars: template.vars },
        idempotencyKey,
      );
    } catch (templateError) {
      if (templateUnavailable(templateError) && (!windowOpen || !contact?.conversation_id)) {
        throw new HttpError(503, `The approved WhatsApp template "${template.name}" is unavailable.`, "whatsapp_template_unavailable");
      }
      if (!windowOpen || !contact?.conversation_id) {
        throw templateError;
      }
      try {
        return await zernioProvider.send(
          phone,
          message,
          idempotencyKey ? `${idempotencyKey}:window-fallback` : undefined,
        );
      } catch (sendError) {
        if (needsTemplateFallback(sendError)) {
          throw new HttpError(409, "The WhatsApp 24-hour messaging window is closed. Open WhatsApp and message Fetcha before requesting a code.", "whatsapp_window_closed");
        }
        throw new Error(`WhatsApp template delivery failed: ${errorMessage(templateError)}. 24-hour message fallback failed: ${errorMessage(sendError)}`);
      }
    }
  }
  if (windowOpen) {
    try {
      return await zernioProvider.send(phone, message, idempotencyKey);
    } catch (sendError) {
      if ((!contact?.conversation_id || needsTemplateFallback(sendError)) && !template) {
        throw new HttpError(409, "The WhatsApp 24-hour messaging window is closed. Open WhatsApp and message Fetcha before requesting a code.", "whatsapp_window_closed");
      }
      if (!template || (!options.fallbackOnAnySendError && !needsTemplateFallback(sendError))) throw sendError;
      try {
        return await zernioProvider.sendTemplate(
          phone,
          { name: template.name, lang: "en", vars: template.vars },
          idempotencyKey ? `${idempotencyKey}:template-fallback` : undefined,
        );
      } catch (templateError) {
        if (templateUnavailable(templateError)) {
          throw new HttpError(409, "The WhatsApp template is unavailable. Push notifications will still continue.", "whatsapp_template_unavailable");
        }
        throw new Error(`WhatsApp message failed: ${errorMessage(sendError)}. Template fallback failed: ${errorMessage(templateError)}`);
      }
    }
  }
  if (template) {
    try {
      return await zernioProvider.sendTemplate(phone, { name: template.name, lang: "en", vars: template.vars }, idempotencyKey);
    } catch (templateError) {
      if (templateUnavailable(templateError)) {
        throw new HttpError(409, "The WhatsApp template is unavailable. Push notifications will still continue.", "whatsapp_template_unavailable");
      }
      throw templateError;
    }
  }
  throw new HttpError(409, "The WhatsApp 24-hour messaging window is closed. Open WhatsApp and message Fetcha before requesting a code.", "whatsapp_window_closed");
}

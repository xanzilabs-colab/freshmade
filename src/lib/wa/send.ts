import "server-only";
import { supabaseAdmin } from "../supabase/admin";
import { zernioProvider } from "./zernio";
import type { WaOut } from "./types";

const WINDOW_MS = 23.5 * 60 * 60 * 1000;

export async function sendWa(phone: string, message: WaOut, template?: { name: string; vars: string[] }, idempotencyKey?: string) {
  const { data: contact, error } = await supabaseAdmin().from("wa_contacts")
    .select("last_inbound_at,conversation_id").eq("phone_e164", phone).maybeSingle();
  if (error) throw error;
  const windowOpen = contact?.conversation_id && contact.last_inbound_at
    && Date.now() - new Date(contact.last_inbound_at).getTime() < WINDOW_MS;
  if (windowOpen) return zernioProvider.send(phone, message, idempotencyKey);
  if (template) return zernioProvider.sendTemplate(phone, { name: template.name, lang: "en", vars: template.vars }, idempotencyKey);
  throw new Error("A WhatsApp message template is required outside the 24-hour messaging window.");
}

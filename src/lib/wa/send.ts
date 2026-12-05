import "server-only";
import { supabaseAdmin } from "../supabase/admin";
import { zernioProvider } from "./zernio";
import type { WaOut } from "./types";

const WINDOW_MS = 23.5 * 60 * 60 * 1000;

export async function sendWa(phone: string, message: WaOut, template?: { name: string; vars: string[] }) {
  const { data: contact, error } = await supabaseAdmin().from("wa_contacts").select("last_inbound_at").eq("phone_e164", phone).maybeSingle();
  if (error) throw error;
  const windowOpen = contact?.last_inbound_at && Date.now() - new Date(contact.last_inbound_at).getTime() < WINDOW_MS;
  if (windowOpen) return zernioProvider.send(phone, message);
  if (template) return zernioProvider.sendTemplate(phone, { name: template.name, lang: process.env.WA_TEMPLATE_LANG ?? "en", vars: template.vars });
  throw new Error("A WhatsApp message template is required outside the 24-hour messaging window.");
}

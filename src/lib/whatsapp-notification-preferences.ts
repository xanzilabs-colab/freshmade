import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function getWhatsAppNotificationPreference(input: {
  phone: string | null;
  phoneVerified: boolean;
}) {
  if (!input.phone || !input.phoneVerified) {
    return { phone: input.phone, phoneVerified: false, whatsappUpdates: false };
  }
  const { data: contact, error } = await supabaseAdmin().from("wa_contacts")
    .select("opted_in").eq("phone_e164", input.phone).maybeSingle();
  if (error) throw error;
  return {
    phone: input.phone,
    phoneVerified: true,
    whatsappUpdates: contact?.opted_in ?? false,
  };
}

export async function setWhatsAppNotificationPreference(input: {
  userId: string;
  phone: string | null;
  phoneVerified: boolean;
  optedIn: boolean;
  vendorId?: string;
}) {
  if (!input.phone || !input.phoneVerified) {
    throw new HttpError(409, "Verify your WhatsApp number before enabling WhatsApp notifications.");
  }
  const { error } = await supabaseAdmin().from("wa_contacts").upsert({
    phone_e164: input.phone,
    user_id: input.userId,
    ...(input.vendorId ? { vendor_id: input.vendorId } : {}),
    opted_in: input.optedIn,
  }, { onConflict: "phone_e164" });
  if (error) throw error;
}

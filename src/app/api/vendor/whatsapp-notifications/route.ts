import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  getWhatsAppNotificationPreference,
  setWhatsAppNotificationPreference,
} from "@/lib/whatsapp-notification-preferences";

const Input = z.object({ optedIn: z.boolean() });

async function getVerifiedVendorPhone(userId: string, vendor: { id: string; whatsapp_e164: string | null }) {
  const { data: profile, error } = await supabaseAdmin().from("profiles")
    .select("phone_e164,phone_verified").eq("id", userId).single();
  if (error) throw error;
  return {
    phone: vendor.whatsapp_e164,
    phoneVerified: Boolean(vendor.whatsapp_e164 && profile.phone_verified
      && (!profile.phone_e164 || profile.phone_e164 === vendor.whatsapp_e164)),
  };
}

export async function GET() {
  try {
    const { user, vendor } = await requireVendor();
    const phone = await getVerifiedVendorPhone(user.id, vendor);
    return Response.json(await getWhatsAppNotificationPreference(phone), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const { optedIn } = Input.parse(await request.json());
    const phone = await getVerifiedVendorPhone(user.id, vendor);
    await setWhatsAppNotificationPreference({ userId: user.id, vendorId: vendor.id, ...phone, optedIn });
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

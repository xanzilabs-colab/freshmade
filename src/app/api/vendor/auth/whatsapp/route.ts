import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { sendVendorPhoneLinkCode } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function GET() {
  try {
    const { user, vendor } = await requireVendor();
    const { data: profile, error } = await supabaseAdmin().from("profiles")
      .select("phone_e164,phone_verified").eq("id", user.id).single();
    if (error) throw error;
    return Response.json({
      phone: vendor.whatsapp_e164,
      verified: Boolean(vendor.whatsapp_e164 && profile.phone_verified
        && (!profile.phone_e164 || profile.phone_e164 === vendor.whatsapp_e164)),
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requireVendor();
    const { phone } = Input.parse(await request.json());
    const result = await sendVendorPhoneLinkCode(phone, user.id);
    return Response.json({
      sent: !result.alreadyLinked,
      phone: result.phone,
      message: result.alreadyLinked ? "This WhatsApp number is already verified for your shop." : "A verification code is on its way.",
    });
  } catch (error) {
    return toWhatsAppWindowResponse(error, "Hi, I need help linking my WhatsApp number to my vendor account.");
  }
}

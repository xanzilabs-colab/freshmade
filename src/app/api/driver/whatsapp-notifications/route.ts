import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  getWhatsAppNotificationPreference,
  setWhatsAppNotificationPreference,
} from "@/lib/whatsapp-notification-preferences";

const Input = z.object({ optedIn: z.boolean() });

async function getVerifiedDriverPhone(userId: string) {
  const { data: profile, error } = await supabaseAdmin().from("profiles")
    .select("phone_e164,phone_verified").eq("id", userId).single();
  if (error) throw error;
  return {
    phone: profile.phone_e164,
    phoneVerified: Boolean(profile.phone_e164 && profile.phone_verified),
  };
}

export async function GET() {
  try {
    const user = await requireRole("driver");
    const phone = await getVerifiedDriverPhone(user.id);
    return Response.json(await getWhatsAppNotificationPreference(phone), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireRole("driver");
    const { optedIn } = Input.parse(await request.json());
    const phone = await getVerifiedDriverPhone(user.id);
    await setWhatsAppNotificationPreference({ userId: user.id, ...phone, optedIn });
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

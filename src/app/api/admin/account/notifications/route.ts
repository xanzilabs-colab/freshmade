import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: contact, error: contactError }] = await Promise.all([
      admin.from("profiles").select("phone_e164,phone_verified").eq("id", user.id).single(),
      admin.from("wa_contacts").select("opted_in").eq("user_id", user.id).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (contactError) throw contactError;
    return Response.json({
      phone_e164: profile.phone_e164,
      phone_verified: profile.phone_verified,
      whatsappLinked: Boolean(profile.phone_verified && contact),
      whatsappUpdates: contact?.opted_in ?? false,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireRole("admin");
    const { whatsappUpdates } = z.object({ whatsappUpdates: z.boolean() }).parse(await request.json());
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("phone_e164,phone_verified").eq("id", user.id).single();
    if (profileError) throw profileError;
    if (!profile.phone_verified || !profile.phone_e164) throw new HttpError(409, "Link and verify your WhatsApp number before changing WhatsApp alerts.");
    const { error } = await admin.from("wa_contacts").upsert({
      phone_e164: profile.phone_e164,
      user_id: user.id,
      opted_in: whatsappUpdates,
    }, { onConflict: "phone_e164" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

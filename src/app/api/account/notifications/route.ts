import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { count, error: pushError }, { data: contact, error: contactError }] = await Promise.all([
      admin.from("profiles").select("phone_e164,phone_verified").eq("id", user.id).single(),
      admin.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("kind", "webpush"),
      admin.from("wa_contacts").select("opted_in").eq("user_id", user.id).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (pushError) throw pushError;
    if (contactError) throw contactError;
    return Response.json({
      pushEnabled: (count ?? 0) > 0,
      whatsappLinked: Boolean(profile.phone_verified && contact),
      whatsappUpdates: contact?.opted_in ?? true,
    });
  } catch (error) { return toResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireCustomer();
    const { whatsappUpdates } = z.object({ whatsappUpdates: z.boolean() }).parse(await request.json());
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("phone_e164,phone_verified").eq("id", user.id).single();
    if (profileError) throw profileError;
    if (!profile.phone_verified || !profile.phone_e164) throw new HttpError(409, "Link and verify your WhatsApp number before changing WhatsApp updates.");
    const { error } = await admin.from("wa_contacts").upsert({
      phone_e164: profile.phone_e164,
      user_id: user.id,
      opted_in: whatsappUpdates,
    }, { onConflict: "phone_e164" });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

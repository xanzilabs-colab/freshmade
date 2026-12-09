import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

const Input = z.object({ pendingLoginId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const requester = await requireCustomer();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: pending, error: pendingError } = await admin.from("pending_logins")
      .select("verified_user_id,status,expires_at")
      .eq("id", input.pendingLoginId)
      .eq("requested_by_user_id", requester.id)
      .maybeSingle();
    if (pendingError) throw pendingError;
    if (!pending || pending.status !== "completed" || !pending.verified_user_id || Date.parse(pending.expires_at) <= Date.now()) {
      throw new HttpError(410, "This WhatsApp login has expired. Start again in FreshMade.");
    }

    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role,phone_e164,phone_verified")
      .eq("id", pending.verified_user_id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== "customer" || !profile.phone_verified || !profile.phone_e164) {
      throw new HttpError(403, "This WhatsApp account is not eligible for customer sign-in.");
    }

    const { data: target, error: targetError } = await admin.auth.admin.getUserById(pending.verified_user_id);
    if (targetError || !target.user) throw new HttpError(500, "Could not load the linked customer account.");
    const email = target.user.email;
    if (!email) throw new HttpError(500, "The linked customer account is missing its sign-in identity. Contact support.");

    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (linkError || !link.properties?.hashed_token) throw new HttpError(500, "Could not create a secure sign-in session.");
    const supabase = await supabaseServer();
    const { error: signInError } = await supabase.auth.verifyOtp({
      token_hash: link.properties.hashed_token,
      type: "magiclink",
    });
    if (signInError) throw new HttpError(500, "Could not complete customer sign-in.");

    return Response.json({ signedIn: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

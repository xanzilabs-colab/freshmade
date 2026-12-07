import { currentUser } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) throw new HttpError(401, "Please sign in.");
    const { data: profile, error } = await supabaseAdmin().from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) throw error;
    if (!profile || !["vendor", "driver", "admin"].includes(profile.role)) throw new HttpError(403, "Staff access required.");
    const provider = getPayments();
    if (!provider.listBanks) throw new HttpError(503, "Bank payouts are not configured.");
    return Response.json({ banks: await provider.listBanks() }, {
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

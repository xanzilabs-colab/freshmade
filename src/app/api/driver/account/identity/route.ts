import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isManualDriverAuthEmail } from "@/lib/manual-driver-auth";

export async function GET() {
  try {
    const user = await requireRole("driver");
    const { data, error } = await supabaseAdmin().from("profiles")
      .select("phone_e164,phone_verified").eq("id", user.id).single();
    if (error) throw error;
    return Response.json({
      email: isManualDriverAuthEmail(user.email) ? null : user.email ?? null,
      phone: data.phone_e164,
      phoneVerified: data.phone_verified,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

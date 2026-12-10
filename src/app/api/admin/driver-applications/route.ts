import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("driver_applications")
      .select("id,user_id,full_name,email,phone_e164,vehicle_type,is_livestock_courier,status,admin_note,created_at,reviewed_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ applications: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

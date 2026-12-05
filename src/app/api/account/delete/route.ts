import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST() {
  try {
    const user = await requireCustomer();
    const { error } = await supabaseAdmin().from("profiles").update({ deletion_requested_at: new Date().toISOString() }).eq("id", user.id);
    if (error) throw error;
    return Response.json({ requested: true });
  } catch (error) { return toResponse(error); }
}

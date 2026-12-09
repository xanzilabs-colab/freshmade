import { currentUser } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ role: null }, { headers: { "Cache-Control": "private, no-store" } });
    const { data, error } = await supabaseAdmin().from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) throw error;
    return Response.json({
      role: data?.role ?? null,
      userId: user.id,
      isAnonymous: Boolean(user.is_anonymous),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const { id } = await context.params;
    const driverId = Id.parse(id);
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("driver_profiles")
      .select("user_id").eq("user_id", driverId).eq("manually_onboarded", true).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new HttpError(404, "Manually onboarded driver not found.");
    const { data, error } = await admin.from("manual_driver_audit")
      .select("id,actor_id,event,details,created_at").eq("driver_id", driverId)
      .order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return Response.json({ history: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

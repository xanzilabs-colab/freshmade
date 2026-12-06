import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { geoPointWkt } from "@/lib/geo";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100) });
export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { lat, lng, accuracy } = Input.parse(await request.json());
    if (accuracy > 100) throw new HttpError(400, "Location accuracy must be 100 metres or better.");
    const { data: profile, error: profileError } = await supabaseAdmin().from("driver_profiles").select("is_on_duty,is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    if (profile.is_demo) throw new HttpError(403, "Location sharing is disabled for demo drivers.");
    if (!profile.is_on_duty) throw new HttpError(409, "Switch on duty before sharing location.");
    const { error } = await supabaseAdmin().from("driver_profiles").update({ last_location: geoPointWkt({ lat, lng }), last_seen_at: new Date().toISOString() }).eq("user_id", user.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

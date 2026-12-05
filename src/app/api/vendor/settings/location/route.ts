import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Location = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  landmark: z.string().trim().min(2).max(200),
  area: z.string().trim().min(2).max(60),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("vendor_pin_v").select("lat,lng,landmark_note,location_confirmed_at").eq("vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    return Response.json({ location: data, area: vendor.public_area_label ?? "" });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Location.parse(await request.json());
    const { error } = await supabaseAdmin().rpc("save_vendor_location", {
      p_vendor: vendor.id,
      p_lat: input.lat,
      p_lng: input.lng,
      p_landmark: input.landmark,
      p_area: input.area,
      p_actor: user.id,
    });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

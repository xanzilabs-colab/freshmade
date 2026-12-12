import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const AreaBounds = z.object({
  south: z.number().min(-85.051129).max(85.051129),
  west: z.number().min(-180).max(180),
  north: z.number().min(-85.051129).max(85.051129),
  east: z.number().min(-180).max(180),
}).refine((bounds) => bounds.south < bounds.north && bounds.west < bounds.east, {
  message: "Draw a valid operating area on the map.",
});

const Location = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  landmark: z.string().trim().min(2).max(200),
  area: z.string().trim().min(2).max(60),
  mode: z.enum(["pin", "area"]).default("pin"),
  areaBounds: AreaBounds.nullable().optional(),
  googlePlaceId: z.string().trim().max(300).nullable().optional(),
  locationAccuracyM: z.number().int().min(0).max(100_000).nullable().optional(),
  locationSource: z.enum(["search", "gps", "map_pin"]).default("map_pin"),
  satelliteConfirmed: z.literal(true),
}).superRefine((input, context) => {
  if (input.mode === "area" && !input.areaBounds) {
    context.addIssue({ code: "custom", path: ["areaBounds"], message: "Draw an operating area on the map." });
  }
  if (input.locationSource === "gps" && (input.locationAccuracyM ?? Infinity) > 30) {
    context.addIssue({ code: "custom", path: ["locationAccuracyM"], message: "GPS accuracy is too low. Confirm a map pin on satellite view." });
  }
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("vendor_pin_v").select("lat,lng,landmark_note,location_confirmed_at,area_bounds,google_place_id,location_accuracy_m,location_capture_source").eq("vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    return Response.json({ location: data, area: vendor.public_area_label ?? "" });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Location.parse(await request.json());
    const { error } = await supabaseAdmin().rpc("save_vendor_location_selection", {
      p_vendor: vendor.id,
      p_lat: input.lat,
      p_lng: input.lng,
      p_landmark: input.landmark,
      p_area: input.area,
      p_actor: user.id,
      p_area_bounds: input.mode === "area" ? input.areaBounds ?? null : null,
      p_google_place_id: input.googlePlaceId ?? null,
      p_location_accuracy_m: input.locationAccuracyM ?? null,
      p_location_capture_source: input.locationSource,
      p_satellite_confirmed: input.satelliteConfirmed,
    });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { geoPointWkt } from "@/lib/geo";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Input = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100) });
let warnedMissingTrackingTable = false;

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { lat, lng, accuracy } = Input.parse(await request.json());
    if (accuracy > 100) throw new HttpError(400, "Location accuracy must be 100 metres or better.");
    const admin = supabaseAdmin();
    const { data: profile, error: profileError } = await admin.from("driver_profiles").select("is_on_duty,is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    if (profile.is_demo) throw new HttpError(403, "Location sharing is disabled for demo drivers.");
    const { data: activeOrders, error: activeOrdersError } = await admin.from("orders")
      .select("id,customer_id")
      .eq("driver_id", user.id)
      .in("status", ["picked_up", "out_for_delivery"])
      .eq("is_demo", false);
    if (activeOrdersError) throw activeOrdersError;
    if (!profile.is_on_duty && !activeOrders?.length) {
      const { data: activeParcel, error: activeParcelError } = await admin.from("parcel_deliveries")
        .select("id")
        .eq("driver_id", user.id)
        .eq("status", "out_for_delivery")
        .limit(1)
        .maybeSingle();
      if (activeParcelError) throw activeParcelError;
      if (!activeParcel) throw new HttpError(409, "Switch on duty before sharing location.");
    }
    const updatedAt = new Date().toISOString();
    const { error } = await admin.from("driver_profiles").update({ last_location: geoPointWkt({ lat, lng }), last_seen_at: updatedAt }).eq("user_id", user.id);
    if (error) throw error;
    if (activeOrders?.length) {
      const { error: trackingError } = await admin.from("order_tracking_locations").upsert(
        activeOrders.map((order) => ({
          order_id: order.id,
          customer_id: order.customer_id,
          driver_id: user.id,
          lat,
          lng,
          updated_at: updatedAt,
        })),
        { onConflict: "order_id" },
      );
      if (trackingError?.code === "PGRST205" || trackingError?.code === "42P01") {
        if (!warnedMissingTrackingTable) {
          console.warn("order_tracking_locations is not installed; driver coordinates are saved to driver_profiles until its migration is applied.");
          warnedMissingTrackingTable = true;
        }
      } else if (trackingError) {
        throw trackingError;
      }
    }
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

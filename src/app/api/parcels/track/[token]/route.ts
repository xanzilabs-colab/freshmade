import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parcelStatusLabel } from "@/lib/parcel-notifications";

const Token = z.string().regex(/^[a-f0-9]{64}$/);

function parseDriverLocation(value: unknown): { lat: number; lng: number } | null {
  if (typeof value === "string") {
    const match = value.match(/point\s*\(\s*([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*\)/i);
    if (match) return { lng: Number(match[1]), lat: Number(match[2]) };
  }
  if (value && typeof value === "object") {
    const record = value as { coordinates?: unknown; lat?: unknown; lng?: unknown; longitude?: unknown };
    if (Array.isArray(record.coordinates) && record.coordinates.length >= 2) {
      return { lng: Number(record.coordinates[0]), lat: Number(record.coordinates[1]) };
    }
    if (typeof record.lat === "number" && (typeof record.lng === "number" || typeof record.longitude === "number")) {
      return { lat: record.lat, lng: typeof record.lng === "number" ? record.lng : record.longitude as number };
    }
  }
  return null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!Token.safeParse(token).success) throw new HttpError(404, "Parcel tracking link is invalid.");
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,service_number,status,parcel_size,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,driver_id,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at")
      .eq("tracking_token", token)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Parcel tracking link is invalid or expired.");
    let driverLocation: { lat: number; lng: number; last_seen_at: string } | null = null;
    if (data.status === "out_for_delivery" && data.driver_id) {
      const { data: location, error: locationError } = await supabaseAdmin().from("driver_profiles")
        .select("last_location,last_seen_at").eq("user_id", data.driver_id).maybeSingle();
      if (!locationError && location?.last_location && location.last_seen_at
        && Date.parse(location.last_seen_at) > Date.now() - 120_000) {
        const point = parseDriverLocation(location.last_location);
        if (point) driverLocation = { ...point, last_seen_at: location.last_seen_at };
      }
    }
    return Response.json({
      parcel: {
        ...data,
        status_label: parcelStatusLabel(data.status, data.driver_arrived_at),
        driver_location: driverLocation,
      },
    }, {
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}

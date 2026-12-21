import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { decryptParcelDropoffPin, decryptParcelPickupPin } from "@/lib/crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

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

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    if (!Id.safeParse(id).success) throw new HttpError(404, "Parcel not found.");
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,service_number,status,parcel_size,description,pickup_address,pickup_landmark,pickup_lat,pickup_lng,sender_name,sender_phone_e164,dropoff_address,dropoff_landmark,dropoff_lat,dropoff_lng,recipient_name,recipient_phone_e164,payer,parcel_price_cents,service_fee_cents,fare_cents,cash_collected_at,payment_status,payment_option,payment_method,payment_received_method,payment_collected_at,pickup_pin_encrypted,dropoff_pin_encrypted,image_paths,pickup_image_paths,driver_id,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at,tracking_token")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Parcel not found.");
    const { tracking_token, pickup_pin_encrypted, dropoff_pin_encrypted, image_paths, pickup_image_paths, ...parcel } = data;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(_request.url).origin;
    const trackingUrl = new URL(`/parcels/track/${tracking_token}`, appUrl).toString();
    const senderImagePaths = image_paths ?? [];
    const pickupImagePaths = pickup_image_paths ?? [];
    const allImagePaths = [...senderImagePaths, ...pickupImagePaths];
    const { data: signedImages, error: signedImagesError } = allImagePaths.length
      ? await supabaseAdmin().storage.from("parcel-images").createSignedUrls(allImagePaths, 300)
      : { data: [], error: null };
    if (signedImagesError) throw signedImagesError;
    const signedImagesByPath = new Map((signedImages ?? []).map((image) => [image.path, image]));
    const getImageUrl = (path: string) => {
      const signed = signedImagesByPath.get(path);
      if (!signed?.signedUrl || signed.error) throw new Error("Could not sign parcel photos.");
      return signed.signedUrl;
    };
    const images = senderImagePaths.map(getImageUrl);
    const pickupImages = pickupImagePaths.map(getImageUrl);
    const paymentReady = data.payment_status !== "pending" && data.payment_status !== "failed" && data.payment_status !== "refunded";
    const pins = {
      pickupPin: paymentReady && ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"].includes(data.status) && pickup_pin_encrypted
        ? decryptParcelPickupPin(pickup_pin_encrypted)
        : null,
      dropoffPin: paymentReady && ["picked_up", "out_for_delivery", "delivered"].includes(data.status) && dropoff_pin_encrypted
        ? decryptParcelDropoffPin(dropoff_pin_encrypted)
        : null,
    };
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
      parcel: { ...parcel, tracking_url: trackingUrl, image_urls: images, pickup_image_urls: pickupImages, driver_location: driverLocation },
      pins,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

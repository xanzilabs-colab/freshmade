import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { decryptParcelDropoffPin, decryptParcelPickupPin } from "@/lib/crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    if (!Id.safeParse(id).success) throw new HttpError(404, "Parcel not found.");
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,status,parcel_size,description,pickup_address,pickup_landmark,sender_name,sender_phone_e164,dropoff_address,dropoff_landmark,recipient_name,recipient_phone_e164,payer,parcel_price_cents,service_fee_cents,fare_cents,cash_collected_at,payment_status,payment_option,payment_method,payment_received_method,payment_collected_at,pickup_pin_encrypted,dropoff_pin_encrypted,image_paths,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at,tracking_token")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Parcel not found.");
    const { tracking_token, pickup_pin_encrypted, dropoff_pin_encrypted, image_paths, ...parcel } = data;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(_request.url).origin;
    const trackingUrl = new URL(`/parcels/track/${tracking_token}`, appUrl).toString();
    const images = await Promise.all((image_paths ?? []).map(async (path: string) => {
      const { data: signed, error: signedError } = await supabaseAdmin().storage.from("parcel-images").createSignedUrl(path, 300);
      if (signedError) throw signedError;
      return signed.signedUrl;
    }));
    const paymentReady = data.payment_status !== "pending" && data.payment_status !== "failed" && data.payment_status !== "refunded";
    const pins = {
      pickupPin: paymentReady && ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"].includes(data.status) && pickup_pin_encrypted
        ? decryptParcelPickupPin(pickup_pin_encrypted)
        : null,
      dropoffPin: paymentReady && ["picked_up", "out_for_delivery", "delivered"].includes(data.status) && dropoff_pin_encrypted
        ? decryptParcelDropoffPin(dropoff_pin_encrypted)
        : null,
    };
    return Response.json({
      parcel: { ...parcel, tracking_url: trackingUrl, image_urls: images },
      pins,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

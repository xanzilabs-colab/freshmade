import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Id = z.string().uuid();

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    if (!Id.safeParse(id).success) throw new HttpError(404, "Parcel not found.");
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,status,parcel_size,description,pickup_address,pickup_landmark,sender_name,sender_phone_e164,dropoff_address,dropoff_landmark,recipient_name,recipient_phone_e164,payer,parcel_price_cents,service_fee_cents,fare_cents,cash_collected_at,requested_at,assigned_at,picked_up_at,out_for_delivery_at,driver_arrived_at,delivered_at,tracking_token")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Parcel not found.");
    const { tracking_token, ...parcel } = data;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(_request.url).origin;
    const trackingUrl = new URL(`/parcels/track/${tracking_token}`, appUrl).toString();
    return Response.json({ parcel: { ...parcel, tracking_url: trackingUrl } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

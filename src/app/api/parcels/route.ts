import { createHash, randomInt } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { parcelQuote } from "@/lib/parcel-pricing";
import { normalizePhone } from "@/lib/phone";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  parcelSize: z.enum(["small", "medium", "large"]),
  description: z.string().trim().min(3).max(240),
  pickupAddress: z.string().trim().min(5).max(240),
  pickupLandmark: z.string().trim().max(160).optional(),
  senderName: z.string().trim().min(2).max(100),
  senderPhone: z.string().trim().min(7).max(32),
  dropoffAddress: z.string().trim().min(5).max(240),
  dropoffLandmark: z.string().trim().max(160).optional(),
  recipientName: z.string().trim().min(2).max(100),
  recipientPhone: z.string().trim().min(7).max(32),
  payer: z.enum(["sender", "recipient"]),
});

const pinHash = (pin: string) => createHash("sha256").update(pin).digest("hex");

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("parcel_deliveries")
      .select("id,status,parcel_size,description,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,recipient_name,payer,fare_cents,requested_at,assigned_at,picked_up_at,out_for_delivery_at,delivered_at")
      .eq("customer_id", user.id)
      .order("requested_at", { ascending: false });
    if (error) throw error;
    return Response.json({ parcels: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const senderPhone = normalizePhone(input.senderPhone);
    const recipientPhone = normalizePhone(input.recipientPhone);
    if (!senderPhone || !recipientPhone) throw new HttpError(400, "Enter valid South African phone numbers for both people.");

    const pickupPin = String(randomInt(100000, 1000000));
    const dropoffPin = String(randomInt(100000, 1000000));
    const quote = parcelQuote(input.parcelSize);
    const { data, error } = await supabaseAdmin().from("parcel_deliveries").insert({
      customer_id: user.id,
      parcel_size: input.parcelSize,
      description: input.description,
      pickup_address: input.pickupAddress,
      pickup_landmark: input.pickupLandmark || null,
      sender_name: input.senderName,
      sender_phone_e164: senderPhone,
      dropoff_address: input.dropoffAddress,
      dropoff_landmark: input.dropoffLandmark || null,
      recipient_name: input.recipientName,
      recipient_phone_e164: recipientPhone,
      payer: input.payer,
      parcel_price_cents: quote.parcelPriceCents,
      fare_cents: quote.totalCents,
      service_fee_cents: quote.serviceFeeCents,
      pickup_pin_hash: pinHash(pickupPin),
      dropoff_pin_hash: pinHash(dropoffPin),
    }).select("id,status,parcel_size,description,pickup_address,pickup_landmark,dropoff_address,dropoff_landmark,recipient_name,payer,fare_cents,service_fee_cents,requested_at").single();
    if (error) throw error;
    return Response.json({ parcel: data, pickupPin, dropoffPin }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

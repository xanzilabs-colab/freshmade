import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const AddressInput = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().min(1).max(40),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  landmark: z.string().trim().max(200).default(""),
  typedAddressLine: z.string().trim().max(200).optional(),
  formattedAddress: z.string().trim().max(300).optional(),
  googlePlaceId: z.string().trim().max(300).nullable().optional(),
  locationAccuracyM: z.number().int().min(0).max(100_000).nullable().optional(),
  locationSource: z.enum(["search", "gps", "map_pin"]).default("map_pin"),
  pinConfirmed: z.boolean().default(false),
  note: z.string().trim().max(500).default(""),
  isDefault: z.boolean().default(false),
}).superRefine((input, context) => {
  if (input.locationSource === "gps" && (input.locationAccuracyM ?? Infinity) > 30) {
    context.addIssue({ code: "custom", path: ["locationAccuracyM"], message: "GPS accuracy is too low. Confirm your exact pin on the map before saving." });
  }
  if ((input.locationAccuracyM ?? 0) > 30 && input.locationSource === "map_pin" && !input.pinConfirmed) {
    context.addIssue({ code: "custom", path: ["pinConfirmed"], message: "Confirm the delivery pin on the map before saving." });
  }
});

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin()
      .from("customer_address_details")
      .select("id,label,lat,lng,landmark,note,is_default,created_at,typed_address_line,formatted_address,google_place_id,location_accuracy_m,location_source")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ addresses: data ?? [] });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = AddressInput.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("save_customer_address", {
      p_customer: user.id,
      p_id: input.id ?? null,
      p_label: input.label,
      p_lat: input.lat,
      p_lng: input.lng,
      p_landmark: input.landmark || null,
      p_note: input.note || null,
      p_is_default: input.isDefault,
      p_typed_address_line: input.typedAddressLine ?? input.landmark ?? null,
      p_formatted_address: input.formattedAddress ?? null,
      p_google_place_id: input.googlePlaceId ?? null,
      p_location_accuracy_m: input.locationAccuracyM ?? null,
      p_location_source: input.locationSource,
    });
    if (error) {
      if (error.message.includes("Address not found")) throw new HttpError(404, "Address not found.");
      throw error;
    }
    return Response.json({ id: data });
  } catch (error) { return toResponse(error); }
}

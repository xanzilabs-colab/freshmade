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
  note: z.string().trim().max(500).default(""),
  isDefault: z.boolean().default(false),
});

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin()
      .from("customer_address_details")
      .select("id,label,lat,lng,landmark,note,is_default,created_at")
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
    });
    if (error) {
      if (error.message.includes("Address not found")) throw new HttpError(404, "Address not found.");
      throw error;
    }
    return Response.json({ id: data });
  } catch (error) { return toResponse(error); }
}

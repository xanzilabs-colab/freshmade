import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  acceptsDelivery: z.boolean(),
  acceptsCollection: z.boolean(),
  defaultPrepMinutes: z.number().int().min(0).max(240),
  autoAccept: z.boolean(),
}).refine((value) => value.acceptsDelivery || value.acceptsCollection, {
  message: "Choose at least one fulfilment option.",
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    return Response.json({ settings: {
      acceptsDelivery: vendor.accepts_delivery,
      acceptsCollection: vendor.accepts_collection,
      defaultPrepMinutes: vendor.default_prep_minutes,
      autoAccept: vendor.auto_accept,
    } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const { error } = await supabaseAdmin().from("vendors").update({
      accepts_delivery: input.acceptsDelivery,
      accepts_collection: input.acceptsCollection,
      default_prep_minutes: input.defaultPrepMinutes,
      auto_accept: input.autoAccept,
    }).eq("id", vendor.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

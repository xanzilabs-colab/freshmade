import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { advanceVendorOrderQueue } from "@/lib/notify";

const Input = z.object({
  acceptsDelivery: z.boolean(),
  acceptsCollection: z.boolean(),
  defaultPrepMinutes: z.number().int().min(0).max(240),
  minimumOrderCents: z.number().int().min(0).max(2_147_483_647),
  autoAccept: z.boolean(),
  autoAcceptVolumeLimit: z.number().int().min(1).max(500),
  maxActiveOrders: z.number().int().min(1).max(500).nullable(),
}).refine((value) => value.acceptsDelivery || value.acceptsCollection, {
  message: "Choose at least one fulfilment option.",
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data: livestock, error } = await supabaseAdmin().rpc("category_is_livestock", {
      p_category_id: vendor.category_id,
    });
    if (error) throw error;
    return Response.json({ settings: {
      acceptsDelivery: livestock || vendor.accepts_delivery,
      acceptsCollection: livestock || vendor.accepts_collection,
      defaultPrepMinutes: vendor.default_prep_minutes,
      minimumOrderCents: vendor.minimum_order_cents,
      autoAccept: vendor.auto_accept,
      autoAcceptVolumeLimit: vendor.auto_accept_volume_limit,
      maxActiveOrders: vendor.max_active_orders,
      ordersPaused: vendor.orders_paused,
      livestock: Boolean(livestock),
    } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const { data: livestock, error: categoryError } = await supabaseAdmin().rpc("category_is_livestock", {
      p_category_id: vendor.category_id,
    });
    if (categoryError) throw categoryError;
    if (livestock && (!input.acceptsDelivery || !input.acceptsCollection)) {
      throw new HttpError(400, "Live Stock shops must offer both delivery and collection.");
    }
    const { error } = await supabaseAdmin().from("vendors").update({
      accepts_delivery: input.acceptsDelivery,
      accepts_collection: input.acceptsCollection,
      default_prep_minutes: input.defaultPrepMinutes,
      minimum_order_cents: input.minimumOrderCents,
      auto_accept: input.autoAccept,
      auto_accept_volume_limit: input.autoAcceptVolumeLimit,
      max_active_orders: input.maxActiveOrders,
    }).eq("id", vendor.id);
    if (error) throw error;
    if (input.autoAccept) await advanceVendorOrderQueue(vendor.id);
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

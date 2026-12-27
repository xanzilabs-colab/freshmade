import { randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { dispatchShopListNotifications, notifyShopRunDriverOutside } from "@/lib/notify";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), mode: z.enum(["partner_pickup", "in_store"]), partnerId: z.string().uuid().nullable().default(null) }),
  z.object({ action: z.literal("item"), itemId: z.string().uuid(), operation: z.enum(["found", "not_found", "skip", "undo", "note", "alternative"]), quantity: z.number().int().min(0).max(999).optional(), priceCents: z.number().int().positive().max(2_147_483_647).optional(), text: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("cart"), itemId: z.string().uuid(), barcode: z.string().trim().max(80).optional(), quantity: z.number().int().min(1).max(999).default(1) }),
  z.object({ action: z.literal("confirm_cart") }),
  z.object({ action: z.literal("complete"), bagCount: z.number().int().min(0).max(100).default(0) }),
  z.object({ action: z.literal("driver_outside") }),
  z.object({ action: z.literal("transition"), status: z.enum(["out_for_delivery", "delivered", "closed"]), pin: z.string().regex(/^\d{6}$/).optional() }),
]);

async function verifyDeliveryPin(runId: string, value: string) {
  const admin = supabaseAdmin();
  const { data: pin, error } = await admin.from("shop_run_pins")
    .select("pin,attempts").eq("run_id", runId).maybeSingle();
  if (error) throw error;
  if (!pin) throw new HttpError(409, "The delivery PIN is not available yet. Ask the customer to refresh their Shop List.");
  if (pin.attempts >= 5) throw new HttpError(429, "Too many incorrect PIN attempts. Contact support.");

  const supplied = Buffer.from(value);
  const expected = Buffer.from(pin.pin);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    const { error: updateError } = await admin.from("shop_run_pins")
      .update({ attempts: pin.attempts + 1 }).eq("run_id", runId);
    if (updateError) throw updateError;
    throw new HttpError(400, "Wrong delivery PIN.");
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { id } = await params;
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: run, error: runError } = await admin.from("shop_runs")
      .select("id,list_id,driver_id,status,mode,partner_id,shop_lists(payment_option,status,payment_status)").eq("id", id).eq("driver_id", user.id).maybeSingle();
    if (runError) throw runError;
    if (!run) throw new HttpError(404, "Shop Run not found.");

    if (input.action === "start") {
      const list = oneRelation(run.shop_lists);
      if (list?.status !== "claimed" || list.payment_status !== "paid") {
        throw new HttpError(409, "Shopping can start only after the customer’s payment is confirmed.");
      }
      const { data, error } = await admin.rpc("start_shop_run", {
        p_run_id: id,
        p_driver_id: user.id,
        p_mode: input.mode,
        p_partner_id: input.partnerId,
      });
      if (error) {
        if (error.message === "shop_run_not_startable") throw new HttpError(409, "This Shop Run cannot be started yet.");
        if (error.message === "shop_run_payment_required") throw new HttpError(409, "The customer must pay before shopping can start.");
        if (error.message === "shop_run_partner_unavailable") throw new HttpError(409, "Choose an enabled partner with signed terms.");
        throw error;
      }
      await dispatchShopListNotifications(run.list_id);
      return Response.json({ run: data });
    }

    if (input.action === "complete") {
      const { data, error } = await admin.rpc("complete_shop_run", {
        p_run_id: id,
        p_driver_id: user.id,
        p_bag_count: input.bagCount,
      });
      if (error) {
        if (error.message === "shop_run_not_completable" || error.message === "shop_list_not_shopping") throw new HttpError(409, "This Shop Run is not ready to complete.");
        if (error.message === "shop_run_found_item_price_required") throw new HttpError(409, "Enter prices for all found items before completing the Shop Run.");
        if (error.message === "shop_run_receipt_required") throw new HttpError(409, "Upload at least one till-slip photo before completing this in-store Shop Run.");
        if (error.message === "shop_run_cart_not_confirmed") throw new HttpError(409, "Confirm the partner cart before completing this Shop Run.");
        throw error;
      }
      await dispatchShopListNotifications(run.list_id);
      return Response.json(data);
    }

    if (input.action === "driver_outside") {
      const { data, error } = await admin.rpc("mark_shop_run_driver_outside", {
        p_run_id: id,
        p_driver_id: user.id,
      });
      if (error) {
        if (error.message === "shop_run_transition_invalid") {
          throw new HttpError(409, "Mark yourself outside after starting the delivery.");
        }
        throw error;
      }
      await notifyShopRunDriverOutside(id);
      return Response.json({ run: data });
    }

    if (input.action === "cart" || input.action === "confirm_cart") {
      if (run.status !== "shopping" || run.mode !== "partner_pickup" || !run.partner_id) {
        throw new HttpError(409, "Partner cart actions are only available during partner pickup.");
      }
      const { data: cart, error: cartError } = await admin.from("shop_run_carts")
        .select("id,status").eq("run_id", id).maybeSingle();
      if (cartError) throw cartError;
      if (!cart) throw new HttpError(409, "The Shop Run cart is not ready.");
      if (input.action === "confirm_cart") {
        const { error } = await admin.from("shop_run_carts").update({ status: "confirmed", confirmed_at: new Date().toISOString() })
          .eq("id", cart.id).eq("status", "active");
        if (error) throw error;
        const { error: eventError } = await admin.from("shop_run_events").insert({
          run_id: id, event_type: "cart_confirmed", actor_id: user.id,
        });
        if (eventError) throw eventError;
        return Response.json({ confirmed: true });
      }
      const { data: item, error: itemError } = await admin.from("shop_list_items")
        .select("id,status,quantity,catalogue_product_id").eq("id", input.itemId).eq("list_id", run.list_id).maybeSingle();
      if (itemError) throw itemError;
      if (!item) throw new HttpError(404, "List item not found.");
      if (item.status !== "pending" && item.status !== "found") throw new HttpError(409, "This item is no longer waiting for a partner cart update.");
      if (!item.catalogue_product_id && !input.barcode) throw new HttpError(400, "A catalogue item or partner barcode is required.");
      let partnerProductQuery = admin.from("shop_catalogue_partner_products")
        .select("id,partner_id,catalogue_product_id,barcode,price_cents,stock_qty,is_available")
        .eq("partner_id", run.partner_id).eq("is_available", true);
      partnerProductQuery = input.barcode
        ? partnerProductQuery.eq("barcode", input.barcode)
        : partnerProductQuery.eq("catalogue_product_id", item.catalogue_product_id!);
      const { data: partnerProduct, error: partnerProductError } = await partnerProductQuery.maybeSingle();
      if (partnerProductError) throw partnerProductError;
      if (!partnerProduct || partnerProduct.stock_qty === 0) throw new HttpError(404, "This partner has no available match. Mark it manually or try another item.");
      if (item.catalogue_product_id && partnerProduct.catalogue_product_id !== item.catalogue_product_id) {
        throw new HttpError(409, "The scanned barcode does not match this requested catalogue item.");
      }
      if (partnerProduct.stock_qty !== null && input.quantity > partnerProduct.stock_qty) {
        throw new HttpError(409, `Only ${partnerProduct.stock_qty} of this item are available at the partner.`);
      }
      const { error: lineError } = await admin.from("shop_run_cart_lines").upsert({
        cart_id: cart.id,
        list_item_id: item.id,
        catalogue_product_id: partnerProduct.catalogue_product_id,
        partner_product_id: partnerProduct.id,
        barcode: partnerProduct.barcode,
        qty: input.quantity,
        unit_price_cents: partnerProduct.price_cents,
        added_by: user.id,
      }, { onConflict: "cart_id,list_item_id" });
      if (lineError) throw lineError;
      const { error: itemUpdateError } = await admin.from("shop_list_items").update({
        status: "found",
        found_qty: input.quantity,
        found_price_cents: partnerProduct.price_cents,
      }).eq("id", item.id).eq("list_id", run.list_id);
      if (itemUpdateError) throw itemUpdateError;
      const { error: eventError } = await admin.from("shop_run_events").insert({
        run_id: id, event_type: "cart_item_added", actor_id: user.id, list_item_id: item.id,
        payload: { barcode: partnerProduct.barcode, quantity: input.quantity, price_cents: partnerProduct.price_cents },
      });
      if (eventError) throw eventError;
      return Response.json({ added: true, priceCents: partnerProduct.price_cents });
    }

    if (input.action === "transition") {
      if (input.status === "out_for_delivery") {
        const { error: pinError } = await admin.from("shop_run_pins").upsert({
          run_id: id,
          pin: String(randomInt(0, 1_000_000)).padStart(6, "0"),
        }, { onConflict: "run_id", ignoreDuplicates: true });
        if (pinError) throw pinError;
      }
      if (input.status === "delivered") {
        if (!input.pin) throw new HttpError(400, "Enter the customer's delivery PIN.");
        if (run.status !== "out_for_delivery") throw new HttpError(409, "This Shop Run is not out for delivery.");
        await verifyDeliveryPin(id, input.pin);
      }
      const { data, error } = await admin.rpc("transition_shop_run", {
        p_run_id: id,
        p_driver_id: user.id,
        p_target_status: input.status,
      });
      if (error) {
        if (error.message === "shop_run_transition_invalid") {
          throw new HttpError(409, "This Shop Run has changed. Refresh and try again.");
        }
        throw error;
      }
      await dispatchShopListNotifications(run.list_id);
      return Response.json({ run: data });
    }

    if (run.status !== "shopping") throw new HttpError(409, "Items can only be updated while the Shop Run is shopping.");
    const { data: item, error: itemError } = await admin.from("shop_list_items")
      .select("id,list_id,status,quantity,catalogue_product_id,shop_catalogue_products(price_cents)")
      .eq("id", input.itemId).eq("list_id", run.list_id).maybeSingle();
    if (itemError) throw itemError;
    if (!item) throw new HttpError(404, "List item not found.");
    const now = new Date();
    const changes: Record<string, unknown> = {};
    if (input.operation === "found") {
      const quantity = input.quantity ?? item.quantity;
      const priceCents = input.priceCents ?? item.shop_catalogue_products?.[0]?.price_cents ?? null;
      if (quantity < 1 || priceCents === null) throw new HttpError(400, "Enter the quantity found and its price.");
      changes.status = "found";
      changes.found_qty = quantity;
      changes.found_price_cents = priceCents;
      changes.skipped_at = null;
    } else if (input.operation === "not_found") {
      changes.status = "not_found";
      changes.found_qty = 0;
      changes.found_price_cents = null;
    } else if (input.operation === "skip") {
      changes.status = "skipped";
      changes.skipped_at = now.toISOString();
    } else if (input.operation === "undo") {
      if (item.status !== "skipped") throw new HttpError(409, "Only a skipped item can be restored.");
      changes.status = "pending";
      changes.skipped_at = null;
    } else if (input.operation === "note") {
      if (!input.text?.trim()) throw new HttpError(400, "Enter a note before saving.");
      changes.shopper_note = input.text.trim();
    } else {
      if (!input.text?.trim() || input.priceCents === undefined) throw new HttpError(400, "Enter an alternative description and price.");
      changes.alternative_status = "requested";
      changes.alternative_text = input.text.trim();
      changes.alternative_price_cents = input.priceCents;
      changes.alternative_requested_at = now.toISOString();
      changes.alternative_decided_at = null;
      changes.alternative_decided_by = null;
    }
    const { data: updated, error: updateError } = await admin.from("shop_list_items")
      .update(changes).eq("id", item.id).eq("list_id", run.list_id).select("id,status").single();
    if (updateError) {
      if (updateError.message.includes("skipped_item_undo_expired")) throw new HttpError(409, "The 60-second undo window has expired.");
      throw updateError;
    }
    const { error: eventError } = await admin.from("shop_run_events").insert({
      run_id: id,
      event_type: input.operation,
      actor_id: user.id,
      list_item_id: item.id,
      payload: { ...(input.text ? { text: input.text } : {}), ...(input.priceCents ? { price_cents: input.priceCents } : {}) },
    });
    if (eventError) throw eventError;
    return Response.json({ item: updated });
  } catch (error) {
    return toResponse(error);
  }
}

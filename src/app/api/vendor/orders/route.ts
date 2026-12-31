import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse, HttpError } from "@/lib/errors";
import { transitionOrder, vendorAccept } from "@/lib/orders";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { southAfricanDayBounds } from "@/lib/south-africa-date";
import { catalogImageUrl } from "@/lib/catalog-images";
import { isMissingOrderItemChecklistSchema } from "@/lib/order-item-checklist";
import { onlyPayShapEnabled } from "@/lib/env";

const Action = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["accept", "decline", "ready", "collected", "no_show", "item"]),
  prepMinutes: z.number().int().min(0).max(240).optional(),
  pin: z.string().max(20).optional(),
  itemId: z.string().uuid().optional(),
  operation: z.enum(["found", "not_found"]).optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const { start, end } = southAfricanDayBounds();
    const loadModernOrders = () => Promise.all([
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,payshap_reference,payshap_recipient_name,payshap_recipient_shap_id,payshap_expires_at,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot,fulfillment_status,found_qty,checked_at)").eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(100),
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot,fulfillment_status,found_qty,checked_at)").eq("vendor_id", vendor.id).in("status", ["picked_up", "out_for_delivery"])
        .order("created_at", { ascending: false }).limit(1000),
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot,fulfillment_status,found_qty,checked_at)").eq("vendor_id", vendor.id).in("status", ["delivered", "collected"])
        .gte("delivered_at", start).lt("delivered_at", end).order("delivered_at", { ascending: false }).limit(1000),
    ]);
    const loadLegacyOrders = () => Promise.all([
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot)").eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(100),
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot)").eq("vendor_id", vendor.id).in("status", ["picked_up", "out_for_delivery"])
        .order("created_at", { ascending: false }).limit(1000),
      admin.from("orders").select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(id,product_id,name_snapshot,quantity,line_total_cents,options_snapshot)").eq("vendor_id", vendor.id).in("status", ["delivered", "collected"])
        .gte("delivered_at", start).lt("delivered_at", end).order("delivered_at", { ascending: false }).limit(1000),
    ]);
    const modernResults = await loadModernOrders();
    const missingChecklistSchema = modernResults.some((result) => isMissingOrderItemChecklistSchema(result.error));
    const results = missingChecklistSchema
      ? await loadLegacyOrders()
      : modernResults;
    if (missingChecklistSchema) {
      console.warn("The Shop order item checklist migration is not applied; loading legacy item fields.");
    }
    const [{ data: recentOrders, error: recentError }, { data: inTransitOrders, error: inTransitError }, { data: completedToday, error: completedError }] = results;
    if (recentError) throw recentError;
    if (inTransitError) throw inTransitError;
    if (completedError) throw completedError;
    const rawOrders = Array.from(new Map([...(recentOrders ?? []), ...(inTransitOrders ?? []), ...(completedToday ?? [])].map((order) => [order.id, order])).values())
      .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());
    const productIds = [...new Set(rawOrders.flatMap((order) => order.order_items.map((item) => item.product_id)))];
    const { data: products, error: productError } = productIds.length
      ? await admin.from("products").select("id,product_images(path,sort_order)").in("id", productIds)
      : { data: [], error: null };
    if (productError) throw productError;
    const itemImageUrls = new Map((products ?? []).map((product) => {
      const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
      return [product.id, catalogImageUrl(image?.path ?? null, (path) =>
        admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      )];
    }));
    const orders = rawOrders.map((order) => ({
      ...order,
      is_shop_order: vendor.department === "shop" || order.service_number?.startsWith("FS") === true,
      order_items: order.order_items.map((item) => ({
        ...item,
        fulfillment_status: "fulfillment_status" in item ? item.fulfillment_status : "pending",
        found_qty: "found_qty" in item ? item.found_qty : null,
        checked_at: "checked_at" in item ? item.checked_at : null,
        image_url: itemImageUrls.get(item.product_id) ?? null,
      })),
    }));
    const ids = orders.filter((order) => order.status === "ready").map((order) => order.id);
    const groupIds = [...new Set(orders.map((order) => order.group_id))];
    const [{ data: pins, error: pinError }, { data: dropoffs, error: dropoffError }] = await Promise.all([
      ids.length
        ? admin.from("order_pins").select("order_id,kind,pin").in("order_id", ids)
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? admin.from("group_dropoff_v").select("group_id,lat,lng,delivery_landmark,delivery_note").in("group_id", groupIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (pinError) throw pinError;
    if (dropoffError) throw dropoffError;
    const pinByOrder = new Map((pins ?? []).map((row) => [`${row.order_id}:${row.kind}`, row.pin]));
    const dropoffByGroup = new Map((dropoffs ?? []).map((dropoff) => [dropoff.group_id, dropoff]));
    return Response.json({ vendorId: vendor.id, vendorDepartment: vendor.department, orders: orders.map((order) => ({
      ...order,
      dropoff: dropoffByGroup.get(order.group_id) ?? null,
      handoverPin: pinByOrder.get(`${order.id}:${order.fulfilment === "delivery" ? "pickup" : "customer"}`) ?? null,
    })) });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: current, error } = await admin.from("orders").select("id,status,fulfilment,service_number,payment_option,payment_status").eq("id", input.orderId).eq("vendor_id", vendor.id).single();
    if (error || !current) throw new HttpError(404, "Order not found.");
    if (onlyPayShapEnabled() && (current.status === "awaiting_payment_confirmation" || (current.payment_option === "payshap" && current.payment_status !== "paid"))) {
      throw new HttpError(409, "Confirm or verify this PayShap payment before accepting the order.", "payshap_confirmation_required");
    }
    const isShopOrder = vendor.department === "shop" || current.service_number?.startsWith("FS") === true;
    if (input.action === "item") {
      if (!input.itemId || !input.operation) throw new HttpError(400, "Choose a checklist item and its result.");
      if (!isShopOrder) throw new HttpError(409, "Item checklists are available for Shop orders only.");
      if (!["preparing", "ready"].includes(current.status)) {
        throw new HttpError(409, "Checklist items can only be updated while the Shop order is being prepared.");
      }
      const { data: item, error: itemError } = await admin.from("order_items")
        .select("id,quantity").eq("id", input.itemId).eq("order_id", input.orderId).maybeSingle();
      if (itemError) throw itemError;
      if (!item) throw new HttpError(404, "Order item not found.");
      const { error: updateError } = await admin.from("order_items").update({
        fulfillment_status: input.operation,
        found_qty: input.operation === "found" ? item.quantity : 0,
        checked_at: new Date().toISOString(),
      }).eq("id", item.id).eq("order_id", input.orderId);
      if (updateError) throw updateError;
      return Response.json({ item: { id: item.id, fulfillment_status: input.operation } });
    }
    if (input.action === "ready" && isShopOrder) {
      const { data: items, error: itemsError } = await admin.from("order_items")
        .select("fulfillment_status").eq("order_id", input.orderId);
      if (itemsError) throw itemsError;
      if (!items?.length || items.some((item) => item.fulfillment_status === "pending")) {
        throw new HttpError(409, "Check every Shop item as found or not found before marking the order ready.");
      }
    }
    const order = input.action === "accept"
      ? await vendorAccept(input.orderId, vendor.id, input.prepMinutes)
      : await transitionOrder({
          orderId: input.orderId,
          to: input.action === "decline" ? "declined" : input.action === "ready" ? "ready" : input.action === "collected" ? "collected" : "no_show",
          actor: { role: "vendor", vendorId: vendor.id },
          ...(input.pin ? { pin: input.pin } : {}),
          ...(input.action === "decline" ? { note: "Declined by vendor" } : {}),
        });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}

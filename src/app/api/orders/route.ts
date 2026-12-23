import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { oneRelation } from "@/lib/supabase/relations";
import { isMissingScheduledShopSchema } from "@/lib/shop-scheduling";
import { isMissingOrderItemChecklistSchema } from "@/lib/order-item-checklist";

export async function GET(request: Request) {
  try {
    const user = await requireCustomer();
    const paidGroupId = new URL(request.url).searchParams.get("paidGroupId");
    if (paidGroupId) {
      const parsedGroupId = z.string().uuid().safeParse(paidGroupId);
      if (!parsedGroupId.success) throw new HttpError(400, "Invalid checkout reference.");
      const admin = supabaseAdmin();
      const [{ data: group, error: groupError }, { count, error: ordersError }] = await Promise.all([
        admin.from("checkout_groups").select("payment_status")
          .eq("id", parsedGroupId.data).eq("customer_id", user.id).maybeSingle(),
        admin.from("orders").select("id", { count: "exact", head: true })
          .eq("group_id", parsedGroupId.data).eq("customer_id", user.id),
      ]);
      if (groupError) throw groupError;
      if (ordersError) throw ordersError;
      if (!group) throw new HttpError(404, "This checkout could not be found.");
      return Response.json({ orderCreated: (count ?? 0) > 0, paymentStatus: group.payment_status });
    }
    if (user.is_anonymous) return Response.json({ orders: [], accountRequired: true });
    const admin = supabaseAdmin();
    const orderSelection = "id,number,group_id,service_number,status,fulfilment,total_cents,created_at,ready_eta,prep_minutes,is_immediate,scheduled_delivery_at,vendor_id,is_demo,vendors(business_name,slug,logo_path,department,default_prep_minutes),checkout_groups(service_number),order_items(product_id,name_snapshot,quantity,unit_price_cents,options_snapshot,fulfillment_status,found_qty,checked_at)";
    const orderQuery = await admin.from("orders")
      .select(orderSelection)
      .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
    let data = orderQuery.data;
    if (orderQuery.error) {
      if (!isMissingScheduledShopSchema(orderQuery.error) && !isMissingOrderItemChecklistSchema(orderQuery.error)) throw orderQuery.error;
      console.warn("A newer order schema migration is not applied; loading legacy order fields.");
      const { data: legacyOrders, error: legacyError } = await admin.from("orders")
        .select("id,number,group_id,service_number,status,fulfilment,total_cents,created_at,ready_eta,prep_minutes,is_immediate,vendor_id,is_demo,vendors(business_name,slug,logo_path,department,default_prep_minutes),checkout_groups(service_number),order_items(product_id,name_snapshot,quantity,unit_price_cents,options_snapshot)")
        .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
      if (legacyError) throw legacyError;
      data = (legacyOrders ?? []).map((order) => ({
        ...order,
        scheduled_delivery_at: null,
        order_items: order.order_items.map((item) => ({
          ...item,
          fulfillment_status: "pending",
          found_qty: null,
          checked_at: null,
        })),
      }));
    }
    const orderIds = (data ?? []).map((order) => order.id);
    const groupIds = [...new Set((data ?? []).map((order) => order.group_id))];
    const productIds = [...new Set((data ?? []).flatMap((order) => order.order_items.map((item) => item.product_id)))];
    const [{ data: reviews, error: reviewError }, { data: products, error: productError }, { data: statusEvents, error: eventsError }, { data: checkoutOrders, error: checkoutOrdersError }] = await Promise.all([
      orderIds.length
        ? admin.from("shop_reviews").select("order_id,rating").in("order_id", orderIds)
        : Promise.resolve({ data: [], error: null }),
      productIds.length
        ? admin.from("products").select("id,product_images(path,sort_order)").in("id", productIds)
        : Promise.resolve({ data: [], error: null }),
      orderIds.length
        ? admin.from("order_events").select("order_id,to_status,created_at").in("order_id", orderIds).in("to_status", ["delivered", "collected"])
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? admin.from("orders").select("group_id").in("group_id", groupIds).eq("customer_id", user.id)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (reviewError) throw reviewError;
    if (productError) throw productError;
    if (eventsError) throw eventsError;
    if (checkoutOrdersError) throw checkoutOrdersError;
    const ordersPerGroup = new Map<string, number>();
    for (const checkoutOrder of checkoutOrders ?? []) {
      ordersPerGroup.set(checkoutOrder.group_id, (ordersPerGroup.get(checkoutOrder.group_id) ?? 0) + 1);
    }
    const reviewedOrders = new Map((reviews ?? []).map((review) => [review.order_id, review.rating]));
    const completedAt = new Map<string, string>();
    for (const event of statusEvents ?? []) {
      const current = completedAt.get(event.order_id);
      if (!current || event.created_at > current) completedAt.set(event.order_id, event.created_at);
    }
    const itemImageUrls = new Map((products ?? []).map((product) => {
      const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
      return [product.id, catalogImageUrl(image?.path ?? null, (path) =>
        admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      )];
    }));
    return Response.json({
      orders: (data ?? []).map((order) => ({
        ...order,
        completed_at: completedAt.get(order.id) ?? null,
        order_items: order.order_items.map((item) => ({
          ...item,
          fulfillment_status: item.fulfillment_status ?? "pending",
          found_qty: item.found_qty ?? null,
          checked_at: item.checked_at ?? null,
          image_url: itemImageUrls.get(item.product_id) ?? null,
        })),
        vendor_logo_url: catalogImageUrl(oneRelation(order.vendors)?.logo_path ?? null, (path) =>
          admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl,
        ),
        has_review: reviewedOrders.has(order.id),
        review_rating: reviewedOrders.get(order.id) ?? null,
      })),
    });
  } catch (error) { return toResponse(error); }
}

import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { transitionOrder } from "@/lib/orders";
import { catalogImageUrl } from "@/lib/catalog-images";
import { isMissingScheduledShopSchema } from "@/lib/shop-scheduling";
import { isMissingOrderItemChecklistSchema } from "@/lib/order-item-checklist";

const Action = z.object({ action: z.literal("cancel") });

function parseDriverLocation(value: unknown): { lat: number; lng: number } | null {
  if (typeof value === "string") {
    const match = value.match(/point\s*\(\s*([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*\)/i);
    if (match) {
      const point = { lng: Number(match[1]), lat: Number(match[2]) };
      if (Number.isFinite(point.lat) && Number.isFinite(point.lng)
        && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) return point;
    }
  }
  if (value && typeof value === "object") {
    const record = value as { coordinates?: unknown; lat?: unknown; lng?: unknown; longitude?: unknown };
    if (Array.isArray(record.coordinates) && record.coordinates.length >= 2) {
      const point = { lng: Number(record.coordinates[0]), lat: Number(record.coordinates[1]) };
      if (Number.isFinite(point.lat) && Number.isFinite(point.lng)
        && Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) return point;
    }
    const longitude = typeof record.lng === "number" ? record.lng : record.longitude;
    if (typeof record.lat === "number" && typeof longitude === "number"
      && Math.abs(record.lat) <= 90 && Math.abs(longitude) <= 180) {
      return { lat: record.lat, lng: longitude };
    }
  }
  return null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "This browser is using a guest session. Sign in with the account that owns this order.");
    const { id } = await params;
    const admin = supabaseAdmin();
    const orderQuery = await admin.from("orders")
      .select("id,number,service_number,status,fulfilment,is_demo,is_immediate,prep_minutes,total_cents,subtotal_cents,discount_cents,delivery_fee_cents,tip_amount,payment_method,payment_option,payment_status,amount_received,payshap_reference,payshap_recipient_name,payshap_recipient_shap_id,payshap_expires_at,payshap_confirmed_at,created_at,ready_eta,ready_at,scheduled_release_at,scheduled_delivery_at,driver_id,driver_arrived_at,cancel_reason,vendor_id,group_id,vendors(business_name,slug,department,default_prep_minutes),order_items(product_id,name_snapshot,quantity,unit_price_cents,line_total_cents,options_snapshot,fulfillment_status,found_qty,checked_at)")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    let order = orderQuery.data;
    if (orderQuery.error) {
      if (!isMissingScheduledShopSchema(orderQuery.error) && !isMissingOrderItemChecklistSchema(orderQuery.error)) throw orderQuery.error;
      console.warn("A newer order schema migration is not applied; loading legacy order fields.");
      const { data: legacyOrder, error: legacyError } = await admin.from("orders")
        .select("id,number,service_number,status,fulfilment,is_demo,is_immediate,prep_minutes,total_cents,subtotal_cents,discount_cents,delivery_fee_cents,payment_method,payment_option,payment_status,amount_received,created_at,ready_eta,ready_at,driver_id,driver_arrived_at,cancel_reason,vendor_id,group_id,vendors(business_name,slug,department,default_prep_minutes),order_items(product_id,name_snapshot,quantity,unit_price_cents,line_total_cents,options_snapshot)")
        .eq("id", id).eq("customer_id", user.id).maybeSingle();
      if (legacyError) throw legacyError;
      order = legacyOrder ? {
        ...legacyOrder,
        tip_amount: 0,
        scheduled_release_at: null,
        scheduled_delivery_at: null,
        payshap_reference: null,
        payshap_recipient_name: null,
        payshap_recipient_shap_id: null,
        payshap_expires_at: null,
        payshap_confirmed_at: null,
        order_items: legacyOrder.order_items.map((item) => ({
          ...item,
          fulfillment_status: "pending",
          found_qty: null,
          checked_at: null,
        })),
      } : null;
    }
    if (!order) throw new HttpError(404, "This order is not linked to the account currently signed in.");
    const { data: group, error: groupError } = await admin.from("checkout_groups")
        .select("service_fee_cents,contact_phone_e164,payment_method,payment_status,delivery_landmark,delivery_note,contact_name")
        .eq("id", order.group_id).eq("customer_id", user.id).maybeSingle();
    if (groupError) throw groupError;
    const productIds = [...new Set(order.order_items.map((item) => item.product_id))];
    const { data: products, error: productError } = productIds.length
      ? await admin.from("products")
        .select("id,product_images(path,sort_order)")
        .in("id", productIds)
      : { data: [], error: null };
    if (productError) throw productError;
    const { data: statusEvents, error: eventsError } = await admin.from("order_events")
      .select("to_status,created_at")
      .eq("order_id", id)
      .order("created_at", { ascending: true });
    if (eventsError) throw eventsError;
    let driverLocation: { lat: number; lng: number } | null = null;
    if (["picked_up", "out_for_delivery"].includes(order.status) && order.driver_id) {
      const [{ data: trackingLocation, error: trackingError }, { data: driver, error: driverError }] = await Promise.all([
        admin.from("order_tracking_locations")
          .select("lat,lng,updated_at")
          .eq("order_id", id)
          .eq("driver_id", order.driver_id)
          .maybeSingle(),
        admin.from("driver_profiles")
          .select("last_location,last_seen_at")
          .eq("user_id", order.driver_id)
          .maybeSingle(),
      ]);
      if (trackingError && trackingError.code !== "PGRST205" && trackingError.code !== "42P01") throw trackingError;
      if (driverError) throw driverError;
      const profileLocation = driver?.last_location ? parseDriverLocation(driver.last_location) : null;
      const profileSeenAt = driver?.last_seen_at ? Date.parse(driver.last_seen_at) : Number.NaN;
      const trackingUpdatedAt = trackingLocation ? Date.parse(trackingLocation.updated_at) : Number.NaN;
      if (trackingLocation && (!profileLocation || !Number.isFinite(profileSeenAt) || trackingUpdatedAt >= profileSeenAt)) {
        driverLocation = { lat: trackingLocation.lat, lng: trackingLocation.lng };
      } else if (profileLocation && (trackingLocation || profileSeenAt > Date.now() - 120_000)) {
        driverLocation = profileLocation;
      } else if (trackingLocation) {
        driverLocation = { lat: trackingLocation.lat, lng: trackingLocation.lng };
      }
    }
    const itemImageUrls = new Map((products ?? []).map((product) => {
      const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
      return [product.id, catalogImageUrl(image?.path ?? null, (path) =>
        admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      )];
    }));
    const codeVisible = ["ready", "picked_up", "out_for_delivery", "delivered", "collected"].includes(order.status);
    const [pinResult, shopResult, homeResult] = await Promise.all([
      codeVisible
        ? admin.from("order_pins").select("pin").eq("order_id", id).eq("kind", "customer").maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      admin.from("vendor_pin_v").select("lat,lng,landmark_note,entrance_photo_path")
        .eq("vendor_id", order.vendor_id).maybeSingle(),
      order.fulfilment === "collection"
        ? Promise.resolve({ data: null, error: null })
        : admin.from("group_dropoff_v").select("lat,lng").eq("group_id", order.group_id).maybeSingle(),
    ]);
    if (pinResult.error) throw pinResult.error;
    if (shopResult.error) throw shopResult.error;
    if (homeResult.error) throw homeResult.error;
    const pin = pinResult.data;
    const location = order.fulfilment === "collection" && codeVisible ? shopResult.data : null;
    let review = null;
    if (["delivered", "collected"].includes(order.status) && !order.is_demo) {
      const [{ data: shopReview, error: shopReviewError }, { data: productReviews, error: productReviewsError }] = await Promise.all([
        admin.from("shop_reviews").select("rating,body,tags,photo_paths").eq("order_id", id).maybeSingle(),
        admin.from("product_reviews").select("product_id,rating,body").eq("order_id", id).eq("customer_id", user.id),
      ]);
      if (shopReviewError) throw shopReviewError;
      if (productReviewsError) throw productReviewsError;
      if (shopReview) {
        review = {
          rating: shopReview.rating,
          body: shopReview.body,
          tags: shopReview.tags ?? [],
          photos: (shopReview.photo_paths ?? []).map((path: string) => admin.storage.from("review-images").getPublicUrl(path).data.publicUrl),
          items: productReviews ?? [],
        };
      }
    }
    return Response.json({
      order: {
        ...order,
        order_items: order.order_items.map((item) => ({
          ...item,
          fulfillment_status: item.fulfillment_status ?? "pending",
          found_qty: item.found_qty ?? null,
          checked_at: item.checked_at ?? null,
          image_url: itemImageUrls.get(item.product_id) ?? null,
        })),
        delivery_landmark: group?.delivery_landmark ?? null,
        delivery_note: group?.delivery_note ?? null,
        contact_name: group?.contact_name ?? null,
      },
      group,
      pin: pin?.pin ?? null,
      tracking: {
        shop: shopResult.data ? { lat: shopResult.data.lat, lng: shopResult.data.lng } : null,
        home: homeResult.data ? { lat: homeResult.data.lat, lng: homeResult.data.lng } : null,
        driver: driverLocation,
        paymentMethod: group?.payment_method ?? order.payment_method,
        paymentStatus: group?.payment_status ?? order.payment_status,
        subtotalCents: order.subtotal_cents,
        deliveryFeeCents: order.delivery_fee_cents,
        serviceFeeCents: group?.service_fee_cents,
        tipAmountCents: Math.round(Number(order.tip_amount ?? 0) * 100),
        discountCents: order.discount_cents,
        timeline: Object.fromEntries(statusEvents.map((event) => [event.to_status, event.created_at])),
      },
      collectionLocation: location,
      statusEvents: statusEvents ?? [],
      review,
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Sign in to manage your saved orders.");
    const { id } = await params;
    Action.parse(await request.json());
    const order = await transitionOrder({ orderId: id, to: "cancelled", actor: { role: "customer", userId: user.id }, note: "cancelled by customer" });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}

import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { deliveryFees, type Band } from "@/lib/fees";
import { haversineM } from "@/lib/geo";
import { drivingDistances } from "@/lib/routing";
import { priceLines, type Promo } from "@/lib/pricing";
import { normalizePhone } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { assertPaymentProviderReady, getPayments } from "@/lib/payments";

const Body = z.object({
  lines: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(50) })).min(1).max(40),
  fulfilment: z.enum(["delivery", "collection"]),
  paymentMethod: z.enum(["card", "eft", "cash"]),
  contactName: z.string().trim().min(2).max(60),
  contactPhone: z.string().min(5).max(30),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  landmark: z.string().trim().max(200).optional(),
  note: z.string().trim().max(300).optional(),
  consent: z.literal(true),
  ref: z.string().max(100).nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const body = Body.parse(await request.json());
    const phone = normalizePhone(body.contactPhone);
    if (!phone) throw new HttpError(400, "Enter a valid South African phone number.");
    if (body.paymentMethod === "cash" && body.fulfilment !== "collection") throw new HttpError(400, "Cash is available for collection only.");
    if (body.fulfilment === "delivery" && (body.lat === undefined || body.lng === undefined || !body.landmark)) throw new HttpError(400, "Add your delivery location and a gate or landmark.");

    const admin = supabaseAdmin();
    const settings = await getSettings();
    const ids = [...new Set(body.lines.map((line) => line.productId))];
    if (ids.length !== body.lines.length) throw new HttpError(400, "Remove duplicate items from your cart and try again.");
    const { data: products, error: productError } = await admin.from("products").select("id,vendor_id,price_cents,is_available,deleted_at").in("id", ids);
    if (productError) throw productError;
    if (!products || products.length !== ids.length || products.some((product) => product.deleted_at || !product.is_available)) {
      throw new HttpError(409, "An item is no longer available.", "unavailable");
    }

    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const quantities = new Map(body.lines.map((line) => [line.productId, line.qty]));
    const { data: vendors, error: vendorError } = await admin.from("vendors")
      .select("id,status,is_checked_in,accepts_delivery,accepts_collection,category_id,compliance_documents_due_at,products!inner(id)")
      .in("id", vendorIds);
    if (vendorError) throw vendorError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A shop is no longer accepting orders.", "vendor_closed");
    for (const vendor of vendors) {
      const { data: open, error } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
      if (error) throw error;
      if (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
        throw new HttpError(409, "This shop needs to complete verification before accepting new orders.", "vendor_compliance_required");
      }
      if (!open) throw new HttpError(409, "A shop has just closed. Please update your cart.", "vendor_closed");
      if (body.fulfilment === "delivery" && !vendor.accepts_delivery) throw new HttpError(409, "A shop does not offer delivery.", "no_delivery");
      if (body.fulfilment === "collection" && !vendor.accepts_collection) throw new HttpError(409, "A shop does not offer collection.", "no_collection");
    }

    let deliveryFeeByVendor: Record<string, number> = {};
    if (body.fulfilment === "delivery") {
      const serviceArea = settings.service_area as { lat: number; lng: number; radius_m: number };
      if (haversineM({ lat: body.lat!, lng: body.lng! }, { lat: serviceArea.lat, lng: serviceArea.lng }) > serviceArea.radius_m) {
        throw new HttpError(400, "We do not deliver to this area yet.", "outside_service_area");
      }
      const { data: pins, error } = await admin.from("vendor_pin_v").select("vendor_id,lat,lng").in("vendor_id", vendorIds);
      if (error) throw error;
      const distances = await drivingDistances(
        { lat: body.lat!, lng: body.lng! },
        (pins ?? []).map((pin) => ({ id: pin.vendor_id, lat: pin.lat, lng: pin.lng })),
      );
      if (vendorIds.some((id) => distances[id] === undefined)) throw new HttpError(409, "A shop needs to confirm its location before delivery.");
      const fees = deliveryFees(distances, settings.delivery_bands as Band[], Number(settings.extra_stop_fee_cents));
      if (!fees) throw new HttpError(400, "A shop is outside delivery range.", "delivery_out_of_range");
      deliveryFeeByVendor = fees;
    }

    const { data: promos, error: promoError } = await admin.from("promotions")
      .select("id,type,percent_off,amount_off_cents,bundle_price_cents,promotion_items(product_id,quantity)")
      .in("vendor_id", vendorIds)
      .eq("is_active", true)
      .lte("starts_at", new Date().toISOString());
    if (promoError) throw promoError;
    const priceList = priceLines(products.map((product) => ({
      productId: product.id,
      qty: quantities.get(product.id)!,
      unitPrice: product.price_cents,
    })), ((promos ?? []) as unknown as (Promo & { promotion_items: Promo["items"] })[])
      .map((promo) => ({ ...promo, items: promo.promotion_items })));
    const itemsSubtotal = priceList.reduce((total, line) => total + line.unitPrice * line.qty - line.discount, 0);

    if (body.paymentMethod === "cash") {
      if (itemsSubtotal > Number(settings.max_cash_order_cents)) throw new HttpError(400, "Cash orders are above the collection limit.");
      const { data: eligible, error } = await admin.rpc("cash_eligible", { p_user: user.id, p_phone: phone });
      if (error) throw error;
      if (!eligible) throw new HttpError(403, "Cash unlocks after two completed orders and WhatsApp verification.", "cash_locked");
    }
    if (body.paymentMethod !== "cash") assertPaymentProviderReady();

    const { data: result, error: checkoutError } = await admin.rpc("place_checkout", {
      p_customer: user.id,
      p_fulfilment: body.fulfilment,
      p_payment: body.paymentMethod,
      p_contact_name: body.contactName,
      p_contact_phone: phone,
      p_lat: body.lat ?? 0,
      p_lng: body.lng ?? 0,
      p_landmark: body.landmark ?? null,
      p_note: body.note ?? null,
      p_service_fee_cents: Number(settings.service_fee_cents),
      p_vendor_delivery_fees: deliveryFeeByVendor,
      p_lines: priceList.map((line) => ({
        product_id: line.productId,
        quantity: line.qty,
        unit_price_cents: line.unitPrice,
        discount_cents: line.discount,
        promotion_id: line.promotionId,
      })),
      p_expires_minutes: Number(settings.unpaid_expiry_minutes),
    });
    if (checkoutError) {
      const code = checkoutError.message.split(":")[0];
      const messages: Record<string, string> = {
        unavailable: "An item is no longer available.",
        price_changed: "An item's price has changed.",
        insufficient_stock: "There is not enough stock for an item.",
        vendor_closed: "A shop has just closed.",
      };
      throw new HttpError(409, messages[code] ?? "Could not place your order.", code);
    }
    if (body.ref) {
      const { error } = await admin.from("orders").update({ ref: body.ref }).in("id", result.order_ids);
      if (error) throw error;
    }

    if (body.paymentMethod === "cash") {
      const { notifyOrderEvent } = await import("@/lib/notify");
      for (const id of result.order_ids as string[]) await notifyOrderEvent(id, "awaiting_vendor");
      return Response.json({ groupId: result.group_id, orderIds: result.order_ids, publicCode: result.code });
    }
    const requestOrigin = new URL(request.url).origin;
    const appUrl = process.env.NODE_ENV !== "production" && process.env.PAYMENT_PROVIDER === "mock"
      ? requestOrigin
      : process.env.NEXT_PUBLIC_APP_URL ?? requestOrigin;
    const { data: group, error: groupError } = await admin.from("checkout_groups")
      .select("total_cents").eq("id", result.group_id).single();
    if (groupError) throw groupError;
    const payment = await getPayments().createCheckout({
      groupId: result.group_id,
      reference: result.group_id,
      amountCents: group.total_cents,
      paymentMethod: body.paymentMethod,
      customer: { name: body.contactName, phone },
      returnUrl: `${appUrl}/orders?paid=${result.group_id}`,
      cancelUrl: `${appUrl}/cart`,
      notifyUrl: `${appUrl}/api/webhooks/payments`,
    });
    if (payment.providerRef) {
      const { error: referenceError } = await admin.from("checkout_groups")
        .update({ provider: "mock", provider_reference: payment.providerRef }).eq("id", result.group_id);
      if (referenceError) throw referenceError;
    }
    return Response.json({
      groupId: result.group_id,
      orderIds: result.order_ids,
      publicCode: result.code,
      redirectUrl: payment.redirectUrl,
    });
  } catch (error) {
    return toResponse(error);
  }
}

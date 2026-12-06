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

const Input = z.object({
  lines: z.array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(50) })).min(1).max(40),
  fulfilment: z.enum(["delivery", "collection"]).default("delivery"),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  phone: z.string().min(5).max(30).optional(),
});
export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const settings = await getSettings();
    const ids = [...new Set(input.lines.map((line) => line.productId))];
    if (ids.length !== input.lines.length) throw new HttpError(400, "Remove duplicate cart items.");
    const { data: products, error } = await admin.from("products").select("id,vendor_id,name,price_cents,is_available,track_stock,stock_count,deleted_at").in("id", ids);
    if (error) throw error;
    if (!products || products.length !== ids.length || products.some((product) => product.deleted_at || !product.is_available)) throw new HttpError(409, "An item is unavailable.", "unavailable");
    const qty = new Map(input.lines.map((line) => [line.productId, line.qty]));
    for (const product of products) {
      if (product.track_stock && (product.stock_count ?? 0) < qty.get(product.id)!) throw new HttpError(409, `${product.name} does not have enough stock.`, "insufficient_stock");
    }
    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const { data: vendors, error: vendorError } = await admin.from("vendors")
      .select("id,status,accepts_delivery,accepts_collection,compliance_documents_due_at").in("id", vendorIds);
    if (vendorError) throw vendorError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A vendor is no longer available.", "vendor_closed");
    for (const vendor of vendors) {
      const { data: open, error: openError } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
      if (openError) throw openError;
      if (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
        throw new HttpError(409, "This shop needs to complete verification before accepting new orders.", "vendor_compliance_required");
      }
      if (vendor.status !== "active" || !open) throw new HttpError(409, "A vendor is closed right now.", "vendor_closed");
      if (input.fulfilment === "delivery" && !vendor.accepts_delivery) throw new HttpError(409, "A vendor does not offer delivery.");
      if (input.fulfilment === "collection" && !vendor.accepts_collection) throw new HttpError(409, "A vendor does not offer collection.");
    }
    const { data: promoRows, error: promoError } = await admin.from("promotions")
      .select("id,type,percent_off,amount_off_cents,bundle_price_cents,promotion_items(product_id,quantity)")
      .in("vendor_id", vendorIds).eq("is_active", true).lte("starts_at", new Date().toISOString())
      .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`);
    if (promoError) throw promoError;
    const promos = ((promoRows ?? []) as unknown as (Promo & { promotion_items: Promo["items"] })[]).map((promo) => ({ ...promo, items: promo.promotion_items }));
    const priced = priceLines(products.map((product) => ({ productId: product.id, qty: qty.get(product.id)!, unitPrice: product.price_cents })), promos);
    let deliveryFeeCents = 0;
    if (input.fulfilment === "delivery") {
      if (input.lat === undefined || input.lng === undefined) throw new HttpError(400, "Add your delivery location to check the delivery fee.");
      const area = settings.service_area as { lat: number; lng: number; radius_m: number };
      if (haversineM({ lat: input.lat, lng: input.lng }, { lat: area.lat, lng: area.lng }) > area.radius_m) throw new HttpError(400, "We do not deliver to this area yet.");
      const { data: pins, error: pinError } = await admin.from("vendor_pin_v").select("vendor_id,lat,lng").in("vendor_id", vendorIds);
      if (pinError) throw pinError;
      const distanceByVendor = await drivingDistances(
        { lat: input.lat, lng: input.lng },
        (pins ?? []).map((pin) => ({ id: pin.vendor_id, lat: pin.lat, lng: pin.lng })),
      );
      if (vendorIds.some((id) => distanceByVendor[id] === undefined)) throw new HttpError(409, "A vendor has not confirmed its location.");
      const fees = deliveryFees(distanceByVendor, settings.delivery_bands as Band[], Number(settings.extra_stop_fee_cents));
      if (!fees) throw new HttpError(400, "A vendor is outside delivery range.");
      deliveryFeeCents = Object.values(fees).reduce((sum, fee) => sum + fee, 0);
    }
    const subtotalCents = priced.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
    const discountCents = priced.reduce((sum, line) => sum + line.discount, 0);
    const serviceFeeCents = input.fulfilment === "delivery" ? Number(settings.service_fee_cents) : Number(settings.service_fee_cents);
    let cashAllowed = false;
    if (input.fulfilment === "collection" && input.phone) {
      const phone = normalizePhone(input.phone);
      if (phone) {
        const { data, error: cashError } = await admin.rpc("cash_eligible", { p_user: user.id, p_phone: phone });
        if (cashError) throw cashError;
        cashAllowed = Boolean(data);
      }
    }
    return Response.json({ lines: priced, subtotalCents, discountCents, deliveryFeeCents, serviceFeeCents, totalCents: subtotalCents - discountCents + deliveryFeeCents + serviceFeeCents, cashAllowed });
  } catch (error) { return toResponse(error); }
}

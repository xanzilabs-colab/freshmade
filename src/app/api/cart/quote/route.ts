import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { demoVendorsEnabled } from "@/lib/env";
import { deliveryFees, serviceFeeCents } from "@/lib/fees";
import { haversineM } from "@/lib/geo";
import { drivingDistances } from "@/lib/routing";
import { applyDiscountCode, priceLines, type Promo } from "@/lib/pricing";
import { getDiscountCodePromotions } from "@/lib/discount-codes";
import { getSettings } from "@/lib/settings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { cartLineKey, resolveProductOptions, type ProductOptionGroup } from "@/lib/product-options";
import { supportsProductFulfilment } from "@/lib/product-fulfilment";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { effectiveMinimumOrderCents, getMinimumOrderViolations } from "@/lib/minimum-order";
import { createAutomaticMenuOptionLoader } from "@/lib/automatic-menu-options";
import { estimateShopOrderSchedule } from "@/lib/shop-schedule-service";
import { isSingleVendorEatsOrderAllowed } from "@/lib/order-vendor-rules";

const Input = z.object({
  lines: z.array(z.object({
    productId: z.string().uuid(),
    qty: z.number().int().min(1).max(50),
    optionIds: z.array(z.string().trim().min(1).max(160)).max(160).default([]),
  })).min(1).max(40),
  fulfilment: z.enum(["delivery", "collection"]).default("delivery"),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  phone: z.string().min(5).max(30).optional(),
  promoCode: z.string().trim().min(1).max(30).optional(),
  scheduledShop: z.boolean().default(false),
});
export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const settings = await getSettings();
    const ids = [...new Set(input.lines.map((line) => line.productId))];
    const lineKeys = input.lines.map((line) => cartLineKey(line.productId, line.optionIds));
    if (new Set(lineKeys).size !== lineKeys.length) throw new HttpError(400, "Remove duplicate cart items.");
    const { data: products, error } = await admin.from("products").select("id,vendor_id,vendor_business_category_id,local_market_listing_id,name,menu_category,price_cents,is_available,track_stock,stock_count,available_for_delivery,available_for_collection,deleted_at").in("id", ids);
    if (error) throw error;
    if (!products || products.length !== ids.length || products.some((product) => product.deleted_at || !product.is_available)) throw new HttpError(409, "An item is unavailable.", "unavailable");
    const qty = new Map<string, number>();
    input.lines.forEach((line) => qty.set(line.productId, (qty.get(line.productId) ?? 0) + line.qty));
    for (const product of products) {
      if (qty.get(product.id)! > 50) throw new HttpError(400, "You can order up to 50 of each item.");
      if (product.track_stock && (product.stock_count ?? 0) < qty.get(product.id)!) throw new HttpError(409, `${product.name} does not have enough stock.`, "insufficient_stock");
    }
    const { data: optionRows, error: optionError } = await admin.from("product_option_groups")
      .select("id,product_id,name,selection_type,is_required,max_selections,sort_order,product_options(id,name,price_delta_cents,sort_order)")
      .in("product_id", ids).order("sort_order");
    if (optionError) throw optionError;
    const groupsByProduct = new Map<string, ProductOptionGroup[]>();
    for (const row of optionRows ?? []) {
      const groups = groupsByProduct.get(row.product_id) ?? [];
      groups.push({
        id: row.id,
        name: row.name,
        selection_type: row.selection_type as "single" | "multiple",
        is_required: row.is_required,
        max_selections: row.max_selections,
        sort_order: row.sort_order,
        product_options: (row.product_options ?? []).slice().sort((a, b) => a.sort_order - b.sort_order),
      });
      groupsByProduct.set(row.product_id, groups);
    }
    const addAutomaticMenuOptions = createAutomaticMenuOptionLoader(admin);
    for (const product of products) {
      const menuOptions = await addAutomaticMenuOptions(product.vendor_id, product.id, groupsByProduct.get(product.id) ?? []);
      groupsByProduct.set(product.id, menuOptions.optionGroups);
    }
    const productById = new Map(products.map((product) => [product.id, product]));
    const selectedLines = input.lines.map((line) => {
      const product = productById.get(line.productId)!;
      try {
        const options = resolveProductOptions(groupsByProduct.get(line.productId) ?? [], line.optionIds);
        return {
          ...line,
          unitPrice: product.price_cents + options.priceDeltaCents,
          optionSnapshot: options.snapshot,
        };
      } catch (reason) {
        throw new HttpError(400, reason instanceof Error ? reason.message : "Choose valid options for each item.", "invalid_options");
      }
    });
    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const [{ data: vendors, error: vendorError }, { data: categories, error: categoryError }] = await Promise.all([
      admin.from("vendors")
        .select("id,business_name,minimum_order_cents,category_id,status,is_demo,department,accepts_delivery,accepts_collection,compliance_documents_due_at,orders_paused,is_store_active,auto_accept_volume_limit,max_active_orders").in("id", vendorIds),
      admin.from("categories").select("id,slug,parent_id,is_restricted"),
    ]);
    if (vendorError) throw vendorError;
    if (categoryError) throw categoryError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A vendor is no longer available.", "vendor_closed");
    const assignedCategoryIds = [...new Set(products.flatMap((product) => product.vendor_business_category_id ? [product.vendor_business_category_id] : []))];
    if (assignedCategoryIds.length) {
      const { data: memberships, error: membershipsError } = await admin.from("vendor_category_memberships")
        .select("vendor_id,category_id,status").in("vendor_id", vendorIds).in("category_id", assignedCategoryIds);
      if (membershipsError) throw membershipsError;
      const activeMemberships = new Set((memberships ?? [])
        .filter((membership) => membership.status === "active")
        .map((membership) => `${membership.vendor_id}:${membership.category_id}`));
      if (products.some((product) => product.vendor_business_category_id
        && !activeMemberships.has(`${product.vendor_id}:${product.vendor_business_category_id}`))) {
        throw new HttpError(409, "A restricted or inactive category item is no longer available.", "unavailable");
      }
    }
    if (!isSingleVendorEatsOrderAllowed(vendors)) {
      throw new HttpError(409, "Place an Eats order from one shop at a time. Remove items from other shops to continue.", "single_eats_vendor_required");
    }
    const vendorsWithMinimums = vendors.map((vendor) => ({
      ...vendor,
      minimum_order_cents: products.some((product) => product.vendor_id === vendor.id && product.local_market_listing_id)
        ? 0
        : effectiveMinimumOrderCents(vendor.minimum_order_cents, vendor.category_id, categories ?? []),
    }));
    const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    const { data: activeOrderRows, error: activeOrdersError } = await admin.from("orders")
      .select("vendor_id").in("vendor_id", vendorIds).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"]);
    if (activeOrdersError) throw activeOrdersError;
    const activeCountByVendor = new Map<string, number>();
    for (const order of activeOrderRows ?? []) activeCountByVendor.set(order.vendor_id, (activeCountByVendor.get(order.vendor_id) ?? 0) + 1);
    const hasDemoVendor = vendors.some((vendor) => vendor.is_demo);
    if (hasDemoVendor && !vendors.every((vendor) => vendor.is_demo)) {
      throw new HttpError(400, "Place demo-shop items in a separate order.", "mixed_demo_cart");
    }
    if (hasDemoVendor && !demoVendorsEnabled()) throw new HttpError(409, "Demo shops are currently unavailable.", "demo_disabled");
    if (input.scheduledShop && vendors.some((vendor) => vendor.department !== "shop")) {
      throw new HttpError(400, "Scheduled checkout is available for Shop items only.", "scheduled_shop_only");
    }
    for (const vendor of vendors) {
      const { data: open, error: openError } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
      if (openError) throw openError;
      if (vendor.orders_paused) throw new HttpError(409, "A vendor has paused new orders.", "orders_paused");
      if (!vendor.is_store_active) throw new HttpError(409, "A vendor subscription is inactive.", "subscription_inactive");
      if (!input.scheduledShop && vendorOrderLoad(activeCountByVendor.get(vendor.id) ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders).capacityReached) {
        throw new HttpError(409, "A vendor has reached its active-order limit. Try again when an order is marked ready.", "order_capacity_reached");
      }
      if (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now()) {
        throw new HttpError(409, "This shop needs to complete verification before accepting new orders.", "vendor_compliance_required");
      }
      if (!["active", "proxy_approved"].includes(vendor.status)) {
        throw new HttpError(409, input.scheduledShop ? "This Shop order is not currently available." : "A vendor is not currently available.", "vendor_closed");
      }
      if (!input.scheduledShop && !open) {
        throw new HttpError(409, vendor.department === "shop" ? "Order unavailable. Outside delivery hours." : "A vendor is closed right now.", "vendor_closed");
      }
      if (input.fulfilment === "delivery" && !vendor.accepts_delivery) throw new HttpError(409, "A vendor does not offer delivery.");
      if (input.fulfilment === "collection" && !vendor.accepts_collection) throw new HttpError(409, "A vendor does not offer collection.");
    }
    const schedule = input.scheduledShop ? await estimateShopOrderSchedule(vendorIds) : null;
    if (input.scheduledShop && !schedule) {
      throw new HttpError(409, "A shop in your cart has no upcoming opening hours for a scheduled order.", "schedule_unavailable");
    }
    if (products.some((product) => {
      const vendor = vendorById.get(product.vendor_id);
      return !vendor || !supportsProductFulfilment(product, vendor, input.fulfilment);
    })) {
      throw new HttpError(409, `An item in your cart does not offer ${input.fulfilment}.`, input.fulfilment === "delivery" ? "no_delivery" : "no_collection");
    }
    const { data: promoRows, error: promoError } = await admin.from("promotions")
      .select("id,type,percent_off,amount_off_cents,bundle_price_cents,promotion_items(product_id,quantity)")
      .in("vendor_id", vendorIds).is("discount_campaign_id", null).eq("is_active", true).lte("starts_at", new Date().toISOString())
      .or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`);
    if (promoError) throw promoError;
    const promos = ((promoRows ?? []) as unknown as (Promo & { promotion_items: Promo["items"] })[]).map((promo) => ({ ...promo, items: promo.promotion_items }));
    const priceInputs = selectedLines.map((line) => ({ productId: line.productId, qty: line.qty, unitPrice: line.unitPrice }));
    const autoPriced = priceLines(priceInputs, promos);
    const codePromos = input.promoCode
      ? await getDiscountCodePromotions(input.promoCode, vendorIds, products.map((product) => ({
        id: product.id,
        vendor_id: product.vendor_id,
        menu_category: product.menu_category,
      })), user.id)
      : [];
    if (input.promoCode && !codePromos.length) throw new HttpError(400, "That discount code is invalid, expired, or not for this shop.", "invalid_discount_code");
    const priced = input.promoCode ? applyDiscountCode(autoPriced, codePromos) : autoPriced;
    if (input.promoCode && priced.every((line, index) => line.discount === autoPriced[index].discount)) {
      throw new HttpError(400, "That discount code does not apply to available items in your cart.", "discount_code_not_applicable");
    }
    const minimumOrderViolations = getMinimumOrderViolations(
      selectedLines.map((line) => ({
        vendorId: productById.get(line.productId)!.vendor_id,
        quantity: line.qty,
        unitPriceCents: line.unitPrice,
      })),
      vendorsWithMinimums,
    );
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
      const fees = deliveryFees(distanceByVendor);
      if (!fees) throw new HttpError(400, "Sorry, this address is outside our 10 km delivery zone.", "delivery_out_of_range");
      deliveryFeeCents = Object.values(fees).reduce((sum, fee) => sum + fee, 0);
    }
    const subtotalCents = priced.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
    const discountCents = priced.reduce((sum, line) => sum + line.discount, 0);
    const serviceFeeCentsValue = serviceFeeCents(subtotalCents - discountCents);
    return Response.json({
      lines: priced.map((line, index) => ({ ...line, optionSnapshot: selectedLines[index].optionSnapshot })),
      subtotalCents,
      discountCents,
      deliveryFeeCents,
      serviceFeeCents: serviceFeeCentsValue,
      totalCents: subtotalCents - discountCents + deliveryFeeCents + serviceFeeCentsValue,
      minimumOrderViolations,
      scheduledShop: input.scheduledShop,
      scheduledReleaseAt: schedule?.releaseAt.toISOString() ?? null,
      scheduledDeliveryAt: schedule?.deliveryAt.toISOString() ?? null,
      discountCode: input.promoCode ? input.promoCode.trim().toUpperCase() : null,
    });
  } catch (error) { return toResponse(error); }
}

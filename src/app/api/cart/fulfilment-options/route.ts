import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supportsProductFulfilment } from "@/lib/product-fulfilment";
import { vendorOrderLoad } from "@/lib/vendor-order-load";

const Input = z.object({
  productIds: z.array(z.string().uuid()).min(1).max(40),
  scheduledShop: z.boolean().default(false),
});

export async function POST(request: Request) {
  try {
    await requireCustomer();
    const { productIds, scheduledShop } = Input.parse(await request.json());
    const ids = [...new Set(productIds)];
    const admin = supabaseAdmin();
    const { data: products, error: productError } = await admin.from("products")
      .select("id,vendor_id,local_market_listing_id,is_available,available_for_delivery,available_for_collection,ready_now,prep_minutes,deleted_at").in("id", ids);
    if (productError) throw productError;
    if (!products || products.length !== ids.length || products.some((product) => !product.is_available || product.deleted_at)) {
      throw new HttpError(409, "An item in your cart is no longer available.", "unavailable");
    }

    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const { data: vendors, error: vendorError } = await admin.from("vendors")
      .select("id,business_name,logo_path,department,default_prep_minutes,accepts_delivery,accepts_collection,orders_paused,auto_accept_volume_limit,max_active_orders").in("id", vendorIds);
    if (vendorError) throw vendorError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A shop in your cart is no longer available.", "vendor_closed");
    if (scheduledShop && vendors.some((vendor) => vendor.department !== "shop")) {
      throw new HttpError(400, "Scheduled checkout is available for Shop items only.", "scheduled_shop_only");
    }

    const { data: activeOrderRows, error: activeOrdersError } = await admin.from("orders")
      .select("vendor_id").in("vendor_id", vendorIds).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"]);
    if (activeOrdersError) throw activeOrdersError;
    const activeCountByVendor = new Map<string, number>();
    for (const order of activeOrderRows ?? []) activeCountByVendor.set(order.vendor_id, (activeCountByVendor.get(order.vendor_id) ?? 0) + 1);
    const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    const marketVendorIds = new Set(products
      .filter((product) => product.local_market_listing_id)
      .map((product) => product.vendor_id));
    const shopDetails = vendors.filter((vendor) => !marketVendorIds.has(vendor.id)).map((vendor) => ({
      id: vendor.id,
      businessName: vendor.business_name,
      logo: catalogImageUrl(vendor.logo_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      prepMinutes: Math.max(...products
        .filter((product) => product.vendor_id === vendor.id)
        .map((product) => product.ready_now ? 0 : product.prep_minutes ?? vendor.default_prep_minutes)),
    }));
    if (marketVendorIds.size) {
      shopDetails.push({
        id: "fresh-market",
        businessName: "Fresh from local markets",
        logo: null,
        prepMinutes: Math.max(...products.filter((product) => marketVendorIds.has(product.vendor_id))
          .map((product) => product.ready_now ? 0 : product.prep_minutes ?? 0)),
      });
    }
    const unifiedShopOrder = vendors.every((vendor) => vendor.department === "shop");
    const vendorCanTakeOrders = vendors.every((vendor) => !vendor.orders_paused
      && (scheduledShop || !vendorOrderLoad(activeCountByVendor.get(vendor.id) ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders).capacityReached));
    return Response.json({
      supportsDelivery: vendorCanTakeOrders && products.every((product) => {
        const vendor = vendorById.get(product.vendor_id);
        return vendor ? supportsProductFulfilment(product, vendor, "delivery") : false;
      }),
      supportsCollection: vendorCanTakeOrders && products.every((product) => {
        const vendor = vendorById.get(product.vendor_id);
        return vendor ? supportsProductFulfilment(product, vendor, "collection") : false;
      }),
      ordersPaused: vendors.some((vendor) => vendor.orders_paused),
      capacityReached: vendors.some((vendor) => vendorOrderLoad(activeCountByVendor.get(vendor.id) ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders).capacityReached),
      shopDetails: unifiedShopOrder
        ? [{ id: "shop", businessName: "Shop", logo: null, prepMinutes: Math.max(...shopDetails.map((shop) => shop.prepMinutes)) }]
        : shopDetails,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

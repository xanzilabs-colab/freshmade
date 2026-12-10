import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supportsProductFulfilment } from "@/lib/product-fulfilment";

const Input = z.object({
  productIds: z.array(z.string().uuid()).min(1).max(40),
});

export async function POST(request: Request) {
  try {
    await requireCustomer();
    const { productIds } = Input.parse(await request.json());
    const ids = [...new Set(productIds)];
    const admin = supabaseAdmin();
    const { data: products, error: productError } = await admin.from("products")
      .select("id,vendor_id,is_available,available_for_delivery,available_for_collection,deleted_at").in("id", ids);
    if (productError) throw productError;
    if (!products || products.length !== ids.length || products.some((product) => !product.is_available || product.deleted_at)) {
      throw new HttpError(409, "An item in your cart is no longer available.", "unavailable");
    }

    const vendorIds = [...new Set(products.map((product) => product.vendor_id))];
    const { data: vendors, error: vendorError } = await admin.from("vendors")
      .select("id,accepts_delivery,accepts_collection").in("id", vendorIds);
    if (vendorError) throw vendorError;
    if (!vendors || vendors.length !== vendorIds.length) throw new HttpError(409, "A shop in your cart is no longer available.", "vendor_closed");

    const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    return Response.json({
      supportsDelivery: products.every((product) => {
        const vendor = vendorById.get(product.vendor_id);
        return vendor ? supportsProductFulfilment(product, vendor, "delivery") : false;
      }),
      supportsCollection: products.every((product) => {
        const vendor = vendorById.get(product.vendor_id);
        return vendor ? supportsProductFulfilment(product, vendor, "collection") : false;
      }),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

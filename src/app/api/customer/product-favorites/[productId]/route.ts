import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ProductId = z.string().uuid();

export async function GET(_request: Request, context: { params: Promise<{ productId: string }> }) {
  try {
    const user = await requireCustomer();
    const productId = ProductId.parse((await context.params).productId);
    const { data, error } = await supabaseAdmin().from("customer_favorite_products")
      .select("product_id")
      .eq("customer_id", user.id)
      .eq("product_id", productId)
      .maybeSingle();
    if (error) throw error;
    return Response.json({ isFavorite: Boolean(data) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(_request: Request, context: { params: Promise<{ productId: string }> }) {
  try {
    const user = await requireCustomer();
    const productId = ProductId.parse((await context.params).productId);
    const admin = supabaseAdmin();
    const { data: product, error: productError } = await admin.from("products")
      .select("id,vendor_id,deleted_at")
      .eq("id", productId)
      .is("deleted_at", null)
      .maybeSingle();
    if (productError) throw productError;
    if (!product) throw new HttpError(404, "This item is no longer available.");
    const { data: vendor, error: vendorError } = await admin.from("vendors")
      .select("id")
      .eq("id", product.vendor_id)
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true)
      .maybeSingle();
    if (vendorError) throw vendorError;
    if (!vendor) throw new HttpError(404, "This shop is no longer available.");

    const { error } = await admin.from("customer_favorite_products")
      .upsert({ customer_id: user.id, product_id: productId }, { onConflict: "customer_id,product_id", ignoreDuplicates: true });
    if (error) throw error;
    return Response.json({ isFavorite: true });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ productId: string }> }) {
  try {
    const user = await requireCustomer();
    const productId = ProductId.parse((await context.params).productId);
    const { error } = await supabaseAdmin().from("customer_favorite_products")
      .delete()
      .eq("customer_id", user.id)
      .eq("product_id", productId);
    if (error) throw error;
    return Response.json({ isFavorite: false });
  } catch (error) {
    return toResponse(error);
  }
}

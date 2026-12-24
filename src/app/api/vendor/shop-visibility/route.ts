import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { getPayments } from "@/lib/payments";
import { shopVisibilityPriceCents } from "@/lib/shop-visibility-pricing";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  type: z.enum(["featured_store_card", "sponsored_product", "sponsored_collection"]),
  durationDays: z.number().int().min(1).max(365),
  paymentMethod: z.enum(["earnings", "paystack"]),
  productId: z.string().uuid().optional(),
}).superRefine((input, ctx) => {
  if (![1, 2, 3, 5, 7].includes(input.durationDays) && input.durationDays < 8) {
    ctx.addIssue({ code: "custom", path: ["durationDays"], message: "Choose a listed duration or enter at least 8 days." });
  }
  if (input.type === "sponsored_product" && !input.productId) {
    ctx.addIssue({ code: "custom", path: ["productId"], message: "Choose a product to sponsor." });
  }
  if (input.type !== "sponsored_product" && input.productId) {
    ctx.addIssue({ code: "custom", path: ["productId"], message: "Only sponsored product bookings can include a product." });
  }
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [
      { data: pricing, error: pricingError },
      { data: discounts, error: discountError },
      { data: bookings, error: bookingError },
      { data: products, error: productsError },
      { data: wallet, error: walletError },
    ] = await Promise.all([
      admin.from("shop_visibility_pricing").select("type,duration_days,price_cents,is_active").eq("is_active", true),
      admin.from("shop_visibility_discount_tiers").select("type,discount_from_days,discount_percent,is_active").eq("is_active", true),
      admin.from("shop_visibility_bookings").select("id,type,product_id,duration_days,price_cents,payment_method,payment_status,status,starts_at,ends_at,created_at")
        .eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(50),
      admin.from("products").select("id,name,price_cents,menu_category,sort_order,track_stock,stock_count,product_images(path,sort_order)")
        .eq("vendor_id", vendor.id).is("deleted_at", null).eq("is_available", true).order("sort_order").limit(100),
      admin.rpc("payout_summary", { p_user_id: vendor.owner_id, p_user_role: "vendor" }).single(),
    ]);
    if (pricingError) throw pricingError;
    if (discountError) throw discountError;
    if (bookingError) throw bookingError;
    if (productsError) throw productsError;
    if (walletError) throw walletError;
    const productRows = (products ?? [])
      .filter((product) => !product.track_stock || (product.stock_count ?? 0) > 0)
      .map((product) => {
      const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null;
      return {
        id: product.id,
        name: product.name,
        priceCents: product.price_cents,
        image: catalogImageUrl(image, (key) => admin.storage.from("product-images").getPublicUrl(key).data.publicUrl),
      };
    });
    const productIds = productRows.map((product) => product.id);
    const popularity = new Map<string, number>();
    if (productIds.length) {
      const { data, error } = await admin.rpc("market_popular_products", { p_product_ids: productIds });
      if (error) throw error;
      for (const product of data ?? []) popularity.set(product.product_id, Number(product.order_count));
    }
    productRows.sort((a, b) => (popularity.get(b.id) ?? 0) - (popularity.get(a.id) ?? 0));
    const mediaUrl = (path: string | null) => catalogImageUrl(path, (key) => admin.storage.from("vendor-media").getPublicUrl(key).data.publicUrl);
    return Response.json({
      pricing: pricing ?? [],
      discounts: discounts ?? [],
      bookings: bookings ?? [],
      availableForRequest: Number((wallet as { available_for_request: number }).available_for_request),
      preview: {
        businessName: vendor.business_name,
        category: vendor.category_id,
        cover: await mediaUrl(vendor.cover_path),
        logo: await mediaUrl(vendor.logo_path),
        topItems: productRows.slice(0, 3),
        products: productRows,
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const productId = input.type === "sponsored_product" ? input.productId ?? null : null;
    if (productId) {
      const { data: selectedProduct, error: selectedProductError } = await admin.from("products")
        .select("id,track_stock,stock_count")
        .eq("id", productId)
        .eq("vendor_id", vendor.id)
        .is("deleted_at", null)
        .eq("is_available", true)
        .maybeSingle();
      if (selectedProductError) throw selectedProductError;
      if (!selectedProduct || (selectedProduct.track_stock && (selectedProduct.stock_count ?? 0) <= 0)) {
        throw new HttpError(409, "Choose an available, in-stock product from your shop.");
      }
    }
    const [{ data: pricing, error: pricingError }, { data: discounts, error: discountError }] = await Promise.all([
      admin.from("shop_visibility_pricing").select("type,duration_days,price_cents,is_active").eq("is_active", true),
      admin.from("shop_visibility_discount_tiers").select("type,discount_from_days,discount_percent,is_active").eq("is_active", true),
    ]);
    if (pricingError) throw pricingError;
    if (discountError) throw discountError;
    const priceCents = shopVisibilityPriceCents(pricing ?? [], discounts ?? [], input.type, input.durationDays);
    if (priceCents === null || priceCents <= 0) throw new HttpError(409, "Pricing for this shop visibility option is not available yet.");

    if (input.paymentMethod === "earnings") {
      const { data: bookingId, error } = productId
        ? await admin.rpc("purchase_shop_visibility_with_product", {
          p_vendor: vendor.id,
          p_duration_days: input.durationDays,
          p_product_id: productId,
        })
        : await admin.rpc("purchase_shop_visibility_with_earnings", {
          p_vendor: vendor.id,
          p_type: input.type,
          p_duration_days: input.durationDays,
        });
      if (error) {
        if (error.message.includes("insufficient_available_earnings")) throw new HttpError(409, "Your available earnings balance is too low.");
        if (error.message.includes("shop_visibility_pricing_unavailable")) throw new HttpError(409, "Pricing for this shop visibility option is not available yet.");
        if (error.message.includes("shop_visibility_product_unavailable")) throw new HttpError(409, "Choose an available, in-stock product from your shop.");
        throw error;
      }
      return Response.json({ bookingId, status: "pending_review", productId });
    }

    if (!user.email) throw new HttpError(400, "Add an email address before paying for shop visibility.");
    const reference = randomUUID();
    const { data: booking, error: insertError } = await admin.from("shop_visibility_bookings").insert({
      vendor_id: vendor.id,
      type: input.type,
      product_id: productId,
      duration_days: input.durationDays,
      price_cents: priceCents,
      payment_method: "paystack",
      payment_status: "unpaid",
      paystack_reference: reference,
      status: "pending_payment",
    }).select("*").single();
    if (insertError) throw insertError;

    try {
      const url = new URL(request.url);
      const checkout = await getPayments().createCheckout({
        groupId: reference,
        reference,
        amountCents: priceCents,
        paymentMethod: "card",
        paymentOption: "pay_online",
        customer: {
          name: user.user_metadata?.full_name ?? vendor.business_name,
          ...(vendor.whatsapp_e164 ? { phone: vendor.whatsapp_e164 } : {}),
          email: user.email,
        },
        metadata: { kind: "shop_visibility", bookingId: booking.id, vendorId: vendor.id },
        returnUrl: new URL(`/vendor/promotions?visibilityPayment=verify&reference=${reference}`, url.origin).toString(),
        cancelUrl: new URL("/vendor/promotions?visibilityPayment=cancelled", url.origin).toString(),
        notifyUrl: new URL("/api/webhooks/payments", url.origin).toString(),
      });
      return Response.json({ bookingId: booking.id, redirectUrl: checkout.redirectUrl });
    } catch (reason) {
      const { error: updateError } = await admin.from("shop_visibility_bookings").update({
        status: "rejected",
        moderation_note: "Payment checkout could not be started.",
      }).eq("id", booking.id).eq("status", "pending_payment");
      if (updateError) throw updateError;
      throw reason;
    }
  } catch (error) {
    return toResponse(error);
  }
}

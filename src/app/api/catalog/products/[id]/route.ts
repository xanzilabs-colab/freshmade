import { z } from "zod";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getReviewStats } from "@/lib/reviews";
import { createAutomaticMenuOptionLoader, isAlcoholicProduct } from "@/lib/automatic-menu-options";
import type { ProductOptionGroup } from "@/lib/product-options";

const Id = z.string().uuid();

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (!hasSupabaseEnv()) throw new HttpError(503, "The menu is temporarily unavailable.");
    const id = Id.parse((await context.params).id);
    const admin = supabaseAdmin();
    const { data: product, error: productError } = await admin.from("products")
      .select("id,vendor_id,vendor_business_category_id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection,barcode,attributes,deleted_at,product_images(path,sort_order),shop_catalogue_products(size_label)")
      .eq("id", id).is("deleted_at", null).single();
    if (productError && productError.code !== "PGRST116") throw productError;
    if (!product) throw new HttpError(404, "This menu item is no longer available.");
    const [{ data: membership, error: membershipError }, { data: businessCategory, error: businessCategoryError }] = product.vendor_business_category_id
      ? await Promise.all([
        admin.from("vendor_category_memberships").select("id").eq("vendor_id", product.vendor_id)
          .eq("category_id", product.vendor_business_category_id).eq("status", "active").maybeSingle(),
        admin.from("categories").select("is_restricted").eq("id", product.vendor_business_category_id).maybeSingle(),
      ])
      : [{ data: { id: "legacy-main-category" }, error: null }, { data: null, error: null }];
    if (membershipError) throw membershipError;
    if (businessCategoryError) throw businessCategoryError;
    if (!membership) throw new HttpError(404, "This menu item is no longer available.");

    let vendorQuery = admin.from("vendors")
      .select("id,slug,business_name,logo_path,status,is_demo,is_checked_in,compliance_documents_due_at,default_prep_minutes,accepts_delivery,accepts_collection,orders_paused,auto_accept_volume_limit,max_active_orders")
      .eq("id", product.vendor_id).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
    if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
    const { data: vendor, error: vendorError } = await vendorQuery.single();
    if (vendorError && vendorError.code !== "PGRST116") throw vendorError;
    if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) {
      throw new HttpError(404, "This shop is no longer accepting orders.");
    }

    const [{ data: isOpen, error: openError }, { data: activeOrders, error: activeOrdersError }, { data: optionRows, error: optionError }, reviewSummary, { data: recentReviews, error: reviewsError }] = await Promise.all([
      admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
      admin.from("orders").select("id").eq("vendor_id", vendor.id).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"]),
      admin.from("product_option_groups")
        .select("id,product_id,name,selection_type,is_required,max_selections,sort_order,product_options(id,name,price_delta_cents,sort_order)")
        .eq("product_id", product.id).order("sort_order"),
      getReviewStats(admin, "product", product.id),
      admin.from("product_reviews").select("rating,body,created_at")
        .eq("product_id", product.id).order("created_at", { ascending: false }).limit(3),
    ]);
    if (openError) throw openError;
    if (activeOrdersError) throw activeOrdersError;
    const activeOrderCount = activeOrders?.length ?? 0;
    const highVolume = activeOrderCount >= vendor.auto_accept_volume_limit;
    const capacityReached = vendor.max_active_orders !== null && activeOrderCount >= vendor.max_active_orders;
    if (optionError) throw optionError;
    if (reviewsError) throw reviewsError;
    let optionGroups: ProductOptionGroup[] = (optionRows ?? []).map((group) => ({
      ...group,
      product_options: (group.product_options ?? []).slice().sort((a, b) => a.sort_order - b.sort_order),
    }));
    let recommendedProducts: {
      id: string;
      name: string;
      priceCents: number;
      image: string;
      availableForDelivery: boolean;
      availableForCollection: boolean;
    }[] = [];
    let similarProducts: {
      id: string;
      name: string;
      sizeLabel: string | null;
      priceCents: number;
      image: string;
      availableForDelivery: boolean;
      availableForCollection: boolean;
    }[] = [];
    const warnings: string[] = [];
    try {
      const menuOptions = await createAutomaticMenuOptionLoader(admin)(vendor.id, product.id, optionGroups);
      optionGroups = menuOptions.optionGroups;
      recommendedProducts = menuOptions.recommendedProducts.flatMap((recommendation) => {
        const image = catalogImageUrl(
          recommendation.image_path,
          (imagePath) => admin.storage.from("product-images").getPublicUrl(imagePath).data.publicUrl,
        );
        return image ? [{
          id: recommendation.id,
          name: recommendation.name,
          priceCents: recommendation.price_cents,
          image,
          availableForDelivery: recommendation.available_for_delivery,
          availableForCollection: recommendation.available_for_collection,
        }] : [];
      });
      similarProducts = menuOptions.similarProducts.flatMap((similar) => {
        const image = catalogImageUrl(
          similar.image_path,
          (imagePath) => admin.storage.from("product-images").getPublicUrl(imagePath).data.publicUrl,
        );
        return image ? [{
          id: similar.id,
          name: similar.name,
          sizeLabel: similar.size_label,
          priceCents: similar.price_cents,
          image,
          availableForDelivery: similar.available_for_delivery,
          availableForCollection: similar.available_for_collection,
        }] : [];
      });
    } catch (error) {
      console.error("Could not load optional menu choices for this item.", error);
      warnings.push("Optional drinks and recommendations are temporarily unavailable.");
    }
    const images = (product.product_images ?? []).slice().sort((a, b) => a.sort_order - b.sort_order)
      .flatMap(({ path }) => {
        const url = catalogImageUrl(path, (imagePath) => admin.storage.from("product-images").getPublicUrl(imagePath).data.publicUrl);
        return url ? [url] : [];
      });
    const barcodeSource = product.attributes?.barcodeSource;
    const validBarcodeSource = barcodeSource === "upcitemdb"
      || barcodeSource === "open-products-facts"
      || barcodeSource === "open-food-facts"
      || barcodeSource === "open-beauty-facts"
      || barcodeSource === "open-pet-food-facts"
      || barcodeSource === "own-catalogue"
      ? barcodeSource
      : null;

    return Response.json({
      product: {
        id: product.id,
        name: product.name,
        description: product.description,
        menuCategory: product.menu_category,
        sizeLabel: product.shop_catalogue_products?.[0]?.size_label ?? null,
        isAlcohol: isAlcoholicProduct(product.menu_category, product.name),
        isRestricted: businessCategory?.is_restricted === true || isAlcoholicProduct(product.menu_category, product.name),
        priceCents: product.price_cents,
        isAvailable: product.is_available,
        trackStock: product.track_stock,
        stockCount: product.stock_count,
        readyNow: product.ready_now,
        prepMinutes: product.ready_now ? 0 : product.prep_minutes ?? vendor.default_prep_minutes,
        availableForDelivery: product.available_for_delivery,
        availableForCollection: product.available_for_collection,
        barcode: product.barcode,
        barcodeSource: validBarcodeSource,
        image: images[0] ?? null,
        images,
      },
      vendor: {
        id: vendor.id,
        slug: vendor.slug,
        businessName: vendor.business_name,
        logo: catalogImageUrl(vendor.logo_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
        prepMinutes: vendor.default_prep_minutes,
        acceptsDelivery: vendor.accepts_delivery,
        acceptsCollection: vendor.accepts_collection,
        ordersPaused: vendor.orders_paused,
        isCheckedIn: vendor.is_checked_in,
        highVolume,
        capacityReached,
      },
      isOpen: Boolean(isOpen),
      reviewSummary,
      recentReviews: recentReviews ?? [],
      optionGroups,
      recommendedProducts,
      similarProducts,
      warnings,
    }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } });
  } catch (error) {
    return toResponse(error);
  }
}

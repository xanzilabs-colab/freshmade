import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { marketBrowseCategories } from "@/lib/market-categories";
import { getActiveVendorPromotions } from "@/lib/vendor-promotions";
import { getActiveDiscountCodePromotions } from "@/lib/discount-codes";
import { oneRelation } from "@/lib/supabase/relations";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { haversineM } from "@/lib/geo";
import { effectiveMinimumOrderCents } from "@/lib/minimum-order";
import { aggregateNearbyCatalogueStock } from "@/lib/nearby-stock";

export const dynamic = "force-dynamic";

function missingParentColumn(error: { code?: string; message?: string; details?: string }) {
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "42703" || (message.includes("parent_id") && (message.includes("column") || message.includes("schema cache")));
}

type CatalogueProductRow = { id: string; department_id: string | null; category_id: string | null };

// Supabase caps responses at 1000 rows, so .limit(20_000) silently truncates. Page through instead.
async function fetchAllCatalogueProducts(admin: ReturnType<typeof supabaseAdmin>) {
  const pageSize = 1000;
  const rows: CatalogueProductRow[] = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await admin.from("shop_catalogue_products")
      .select("id,department_id,category_id")
      .eq("is_active", true)
      .order("id")
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) {
      console.error("Could not load catalogue products.", error);
      break;
    }
    rows.push(...((data ?? []) as CatalogueProductRow[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function GET(request: Request) {
  if (!hasSupabaseEnv()) return Response.json({ vendors: [] }, { headers: { "Cache-Control": "no-store" } });
  const admin = supabaseAdmin();
  const url = new URL(request.url);
  const latValue = url.searchParams.get("lat");
  const lngValue = url.searchParams.get("lng");
  const lat = latValue === null || latValue.trim() === "" ? Number.NaN : Number(latValue);
  const lng = lngValue === null || lngValue.trim() === "" ? Number.NaN : Number(lngValue);
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const demoEnabled = demoVendorsEnabled();
  let { data: categories, error: categoryError } = await admin.from("categories")
    .select("id,slug,name,emoji,parent_id").eq("is_active", true).order("sort_order");
  if (categoryError && missingParentColumn(categoryError)) {
    const legacyCategories = await admin.from("categories").select("id,slug,name,emoji")
      .eq("is_active", true).order("sort_order");
    categories = legacyCategories.data?.map((category) => ({ ...category, parent_id: null })) ?? null;
    categoryError = legacyCategories.error;
  }
  if (categoryError) return Response.json({ error: "Could not load food categories." }, { status: 500 });
  const [{ data: catalogueDepartments }, { data: catalogueCategories }, catalogueProducts] = await Promise.all([
    admin.from("shop_catalogue_departments").select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    admin.from("shop_catalogue_categories").select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    fetchAllCatalogueProducts(admin),
  ]);
  let query = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,is_checked_in,accepts_delivery,accepts_collection,default_prep_minutes,minimum_order_cents,compliance_documents_due_at,category_id,auto_accept_volume_limit,max_active_orders,orders_paused,categories!vendors_category_id_fkey(id,name,emoji),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,catalogue_product_id,ready_now,prep_minutes,deleted_at,product_images(path,sort_order))")
    .in("status", ["active", "proxy_approved"])
    .eq("is_store_active", true)
    .is("products.deleted_at", null)
    .order("sort_order", { referencedTable: "products", ascending: true })
    .order("business_name");
  if (!demoEnabled) query = query.eq("is_demo", false);
  const { data, error } = await query;
  if (error) return Response.json({ error: "Could not load vendors." }, { status: 500 });
  const visibleVendorIds = (data ?? []).map((vendor) => vendor.id);
  const { data: assignments, error: assignmentError } = visibleVendorIds.length
    ? await admin.from("vendor_category_assignments")
      .select("vendor_id,category_id,categories!vendor_category_assignments_category_id_fkey(id,name,emoji,parent_id)")
      .in("vendor_id", visibleVendorIds)
    : { data: [], error: null };
  if (assignmentError) return Response.json({ error: "Could not load vendor categories." }, { status: 500 });
  const categoriesByVendor = new Map<string, { id: string; name: string; parent_id: string | null }[]>();
  for (const assignment of assignments ?? []) {
    const category = oneRelation(assignment.categories);
    if (!category) continue;
    categoriesByVendor.set(assignment.vendor_id, [
      ...(categoriesByVendor.get(assignment.vendor_id) ?? []),
      { id: category.id, name: category.name, parent_id: category.parent_id },
    ]);
  }
  const now = Date.now();
  let visibleRows = (data ?? []).filter((vendor) => !vendor.compliance_documents_due_at || Date.parse(vendor.compliance_documents_due_at) > now);
  const [statuses, { data: activeOrders, error: activeOrdersError }] = await Promise.all([
    Promise.all(visibleRows.map((vendor) => admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }))),
    visibleRows.length
      ? admin.from("orders").select("vendor_id").in("vendor_id", visibleRows.map((vendor) => vendor.id)).in("status", ["pending_payment", "awaiting_vendor", "preparing"])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (statuses.some((status) => status.error)) return Response.json({ error: "Could not load vendor availability." }, { status: 500 });
  if (activeOrdersError) return Response.json({ error: "Could not load vendor order volume." }, { status: 500 });
  const activeOrdersByVendor = new Map<string, number>();
  for (const order of activeOrders ?? []) activeOrdersByVendor.set(order.vendor_id, (activeOrdersByVendor.get(order.vendor_id) ?? 0) + 1);
  const orderLoadByVendor = new Map<string, ReturnType<typeof vendorOrderLoad>>();
  visibleRows = visibleRows.map((vendor, index) => {
    orderLoadByVendor.set(vendor.id, vendorOrderLoad(
      activeOrdersByVendor.get(vendor.id) ?? 0,
      vendor.auto_accept_volume_limit,
      vendor.max_active_orders,
    ));
    return { ...vendor, is_open: statuses[index].data === true };
  });
  const nearbyStockByCatalogue = new Map<string, number>();
  if (hasLocation && visibleRows.length) {
    const [{ data: pins, error: pinError }, { data: radiusSetting, error: radiusError }] = await Promise.all([
      admin.from("vendor_pin_v")
        .select("vendor_id,lat,lng").in("vendor_id", visibleRows.map((vendor) => vendor.id)),
      admin.from("platform_settings").select("value").eq("key", "discovery_radius_m").maybeSingle(),
    ]);
    if (pinError) return Response.json({ error: "Could not load nearby shops." }, { status: 500 });
    if (radiusError) return Response.json({ error: "Could not load the nearby shop radius." }, { status: 500 });
    const distanceByVendor = new Map((pins ?? []).map((pin) => [
      pin.vendor_id,
      haversineM({ lat, lng }, { lat: pin.lat, lng: pin.lng }),
    ]));
    visibleRows.sort((a, b) => (distanceByVendor.get(a.id) ?? Number.POSITIVE_INFINITY) - (distanceByVendor.get(b.id) ?? Number.POSITIVE_INFINITY));
    const configuredRadius = Number(radiusSetting?.value);
    const radiusMeters = Number.isFinite(configuredRadius) && configuredRadius > 0 ? configuredRadius : 6_000;
    const stockProducts = visibleRows.flatMap((vendor) => (
      (vendor.products as {
        catalogue_product_id: string | null;
        track_stock: boolean;
        stock_count: number | null;
        is_available: boolean;
        deleted_at: string | null;
      }[] | null) ?? []
    ).filter((product) => !product.deleted_at).map((product) => ({
      ...product,
      distance_m: distanceByVendor.get(vendor.id) ?? null,
    })));
    for (const [catalogueProductId, count] of aggregateNearbyCatalogueStock(stockProducts, radiusMeters)) {
      nearbyStockByCatalogue.set(catalogueProductId, count);
    }
  }
  const productIds = visibleRows.flatMap((vendor) => (
    (vendor.products as { id: string; deleted_at: string | null }[] | null) ?? []
  ).filter((product) => !product.deleted_at).map((product) => product.id));
  const popularity = new Map<string, number>();
  let popularItemsAvailable = true;
  if (productIds.length) {
    const { data: popularProducts, error: popularityError } = await admin.rpc("market_popular_products", { p_product_ids: productIds });
    if (popularityError) {
      popularItemsAvailable = false;
      console.error("Could not load marketplace popularity; continuing with the menu.", popularityError);
    } else {
      for (const product of popularProducts ?? []) popularity.set(product.product_id, Number(product.order_count));
    }
  }
  let promotions;
  let discountCodes;
  try {
    [promotions, discountCodes] = await Promise.all([
      getActiveVendorPromotions(visibleRows.map((vendor) => vendor.id)),
      getActiveDiscountCodePromotions(visibleRows.map((vendor) => vendor.id)),
    ]);
  } catch (error) {
    console.error("Could not load active marketplace promotions.", error);
    return Response.json({ error: "Could not load local offers." }, { status: 500 });
  }
  const promotionByProduct = new Map<string, string>();
  const promotionByVendor = new Map<string, (typeof promotions)[number]>();
  const discountByProduct = new Map<string, string>();
  const discountByVendor = new Map<string, string>();
  for (const promotion of promotions) {
    if (!promotionByVendor.has(promotion.vendorId)) promotionByVendor.set(promotion.vendorId, promotion);
    for (const productId of promotion.productIds) {
      if (!promotionByProduct.has(productId)) promotionByProduct.set(productId, promotion.name);
    }
  }
  for (const discount of discountCodes) {
    if (!discountByVendor.has(discount.vendorId)) discountByVendor.set(discount.vendorId, discount.label);
    for (const productId of discount.productIds) {
      if (!discountByProduct.has(productId)) discountByProduct.set(productId, discount.label);
    }
  }
  const catalogueDepartmentById = new Map((catalogueDepartments ?? []).map((department) => [department.id, department]));
  const catalogueCategoryById = new Map((catalogueCategories ?? []).map((category) => [category.id, category]));
  const catalogueClassificationById = new Map(catalogueProducts.map((product) => [product.id, {
    departmentId: product.department_id as string | null,
    departmentName: catalogueDepartmentById.get(product.department_id as string)?.name ?? null,
    categoryId: product.category_id as string | null,
    categoryName: catalogueCategoryById.get(product.category_id as string)?.name ?? null,
  }]));
  const vendors = visibleRows.map((vendor) => {
    const logoPath = vendor.logo_path as string | null;
    const coverPath = vendor.cover_path as string | null;
    const promotion = promotionByVendor.get(vendor.id);
    return {
      ...vendor,
      minimum_order_cents: effectiveMinimumOrderCents(vendor.minimum_order_cents, vendor.category_id, categories ?? []),
      logo: catalogImageUrl(logoPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      cover: catalogImageUrl(coverPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      categories: categoriesByVendor.get(vendor.id) ?? [],
      category: (() => {
        const category = oneRelation(vendor.categories);
        return category ? { ...category, parent_id: categories?.find((row) => row.id === vendor.category_id)?.parent_id ?? null } : null;
      })(),
      promotionLabel: discountByVendor.get(vendor.id) ?? promotion?.name ?? null,
      high_volume: orderLoadByVendor.get(vendor.id)?.highVolume ?? false,
      capacity_reached: orderLoadByVendor.get(vendor.id)?.capacityReached ?? false,
      products: ((vendor.products as { id: string; name: string; description: string | null; menu_category: string | null; price_cents: number; is_available: boolean; track_stock: boolean; stock_count: number | null; catalogue_product_id: string | null; ready_now: boolean; prep_minutes: number | null; deleted_at: string | null; product_images?: { path: string; sort_order: number }[] }[] | null) ?? []).filter((product) => !product.deleted_at).map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        menu_category: product.menu_category ?? "Other",
        catalogue_department_id: product.catalogue_product_id ? catalogueClassificationById.get(product.catalogue_product_id)?.departmentId ?? null : null,
        catalogue_department_name: product.catalogue_product_id ? catalogueClassificationById.get(product.catalogue_product_id)?.departmentName ?? null : null,
        catalogue_category_id: product.catalogue_product_id ? catalogueClassificationById.get(product.catalogue_product_id)?.categoryId ?? null : null,
        catalogue_category_name: product.catalogue_product_id ? catalogueClassificationById.get(product.catalogue_product_id)?.categoryName ?? null : null,
        price_cents: product.price_cents,
        track_stock: product.track_stock,
        stock_count: product.track_stock ? product.stock_count : null,
        nearby_stock_count: hasLocation && product.catalogue_product_id
          ? nearbyStockByCatalogue.get(product.catalogue_product_id) ?? 0
          : null,
        prep_minutes: product.prep_minutes ?? vendor.default_prep_minutes,
        ready_now: product.ready_now,
        is_available: product.is_available,
        order_count: popularity.get(product.id) ?? 0,
        image: catalogImageUrl(product.product_images?.sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
        promotionLabel: discountByProduct.get(product.id) ?? promotionByProduct.get(product.id) ?? null,
      })),
    };
  });
  const categoriesForBrowsing = marketBrowseCategories(
    (categories ?? []).map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      parent_id: category.parent_id,
    })),
    (catalogueDepartments ?? []).map((department) => ({
      id: department.id,
      name: department.name,
      sort_order: department.sort_order,
    })),
    (catalogueCategories ?? []).map((category) => ({
      id: category.id,
      department_id: category.department_id,
      name: category.name,
      sort_order: category.sort_order,
    })),
  );
  return Response.json({ vendors, categories: categoriesForBrowsing, popularItemsAvailable }, {
    headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" },
  });
}
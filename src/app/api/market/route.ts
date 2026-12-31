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
import { getReviewStats } from "@/lib/reviews";
import { fetchAllPages } from "@/lib/supabase/paginate";
import {
  isMissingShopCatalogueProductSubcategoryColumn,
  isMissingShopCatalogueSubcategoriesTable,
  isMissingVendorMenuProductSubcategoryColumn,
} from "@/lib/shop-catalogue-schema";
import { livestockListingSchemaInstalled } from "@/lib/livestock-server";
import { isWithinOpeningHours } from "@/lib/vendor-opening-hours";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

function missingParentColumn(error: { code?: string; message?: string; details?: string }) {
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "42703" || (message.includes("parent_id") && (message.includes("column") || message.includes("schema cache")));
}

type CatalogueProductRow = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  size_label: string | null;
  price_cents: number;
  image_path: string | null;
  department_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
};
type MenuProductSubcategoryRow = { id: string; subcategory_id: string | null };
type PopularShopMetricRow = {
  vendor_id: string;
  local_order_volume: number | string;
  shop_rating: number | string;
  on_time_prep_percentage: number | string;
};

async function fetchCatalogueClassifications(admin: ReturnType<typeof supabaseAdmin>, productIds: string[]) {
  const pageSize = 500;
  const rows: CatalogueProductRow[] = [];
  const ids = [...new Set(productIds)];
  for (let offset = 0; offset < ids.length; offset += pageSize) {
    const { data, error } = await admin.from("shop_catalogue_products")
      .select("id,name,description,brand,size_label,price_cents,image_path,department_id,category_id,subcategory_id")
      .eq("is_active", true)
      .in("id", ids.slice(offset, offset + pageSize));
    if (isMissingShopCatalogueProductSubcategoryColumn(error)) {
      const legacyResult = await admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,price_cents,image_path,department_id,category_id")
        .eq("is_active", true)
        .in("id", ids.slice(offset, offset + pageSize));
      if (legacyResult.error) throw legacyResult.error;
      rows.push(...((legacyResult.data ?? []).map((product) => ({ ...product, subcategory_id: null })) as CatalogueProductRow[]));
      continue;
    }
    if (error) {
      throw error;
    }
    rows.push(...((data ?? []) as CatalogueProductRow[]));
  }
  return rows;
}

async function fetchMenuProductSubcategoryIds(admin: ReturnType<typeof supabaseAdmin>, productIds: string[]) {
  const pageSize = 500;
  const rows: MenuProductSubcategoryRow[] = [];
  const ids = [...new Set(productIds)];
  for (let offset = 0; offset < ids.length; offset += pageSize) {
    const { data, error } = await admin.from("products")
      .select("id,subcategory_id")
      .in("id", ids.slice(offset, offset + pageSize));
    if (isMissingVendorMenuProductSubcategoryColumn(error)) {
      console.warn("products.subcategory_id is not installed; Browse subcategory filters are unavailable.");
      return new Map<string, string>();
    }
    if (error) throw error;
    rows.push(...((data ?? []) as MenuProductSubcategoryRow[]));
  }
  return new Map(rows.flatMap((product) => product.subcategory_id
    ? [[product.id, product.subcategory_id] as const]
    : []));
}

export async function GET(request: Request) {
  if (!hasSupabaseEnv()) return Response.json({ vendors: [] }, { headers: { "Cache-Control": "no-store" } });
  const admin = supabaseAdmin({ signal: AbortSignal.timeout(15_000) });
  const url = new URL(request.url);
  const latValue = url.searchParams.get("lat");
  const lngValue = url.searchParams.get("lng");
  const lat = latValue === null || latValue.trim() === "" ? Number.NaN : Number(latValue);
  const lng = lngValue === null || lngValue.trim() === "" ? Number.NaN : Number(lngValue);
  const hasLocation = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  const demoEnabled = demoVendorsEnabled();
  let { data: categories, error: categoryError } = await admin.from("categories")
    .select("id,slug,name,emoji,parent_id,is_restricted").eq("is_active", true).order("sort_order");
  if (categoryError && missingParentColumn(categoryError)) {
    const legacyCategories = await admin.from("categories").select("id,slug,name,emoji,is_restricted")
      .eq("is_active", true).order("sort_order");
    categories = legacyCategories.data?.map((category) => ({ ...category, parent_id: null })) ?? null;
    categoryError = legacyCategories.error;
  }
  if (categoryError) return Response.json({ error: "Could not load food categories." }, { status: 500 });
  const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));
  const localMarketRoot = (categories ?? []).find((category) => category.slug === "local-markets");
  const isLocalMarketVendor = (vendor: { category_id: string | null }) => {
    if (!localMarketRoot || !vendor.category_id) return false;
    const category = categoriesById.get(vendor.category_id);
    return category?.id === localMarketRoot.id || category?.parent_id === localMarketRoot.id;
  };
  const [catalogueDepartmentResult, catalogueCategoryResult, catalogueSubcategoryResult] = await Promise.all([
    fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
      .select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
    fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
      .select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
    fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
      .select("id,category_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
  ]);
  const catalogueSubcategories = isMissingShopCatalogueSubcategoriesTable(catalogueSubcategoryResult.error)
    ? []
    : catalogueSubcategoryResult.data;
  if (catalogueDepartmentResult.error || catalogueCategoryResult.error
    || (catalogueSubcategoryResult.error && !isMissingShopCatalogueSubcategoriesTable(catalogueSubcategoryResult.error))) {
    console.error("Could not load the complete Shop catalogue hierarchy.", {
      departmentError: catalogueDepartmentResult.error,
      categoryError: catalogueCategoryResult.error,
      subcategoryError: catalogueSubcategoryResult.error,
    });
    return Response.json({ error: "Could not load catalogue categories." }, { status: 500 });
  }
  const catalogueDepartments = catalogueDepartmentResult.data;
  const catalogueCategories = catalogueCategoryResult.data;
  const livestockFieldsAvailable = await livestockListingSchemaInstalled(admin);
  const vendorQuery = livestockFieldsAvailable
    ? admin.from("vendors")
      .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,is_checked_in,accepts_delivery,accepts_collection,default_prep_minutes,minimum_order_cents,compliance_documents_due_at,category_id,zone_id,auto_accept_volume_limit,max_active_orders,orders_paused,categories!vendors_category_id_fkey(id,name,emoji),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,catalogue_product_id,vendor_business_category_id,local_market_category_id,market_bundle_type,market_bundle_value,market_bundle_unit,livestock_category_id,livestock_color,ready_now,prep_minutes,deleted_at,product_images(path,sort_order))")
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true)
      .is("products.deleted_at", null)
      .order("sort_order", { referencedTable: "products", ascending: true })
      .order("business_name")
    : admin.from("vendors")
      .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,is_checked_in,accepts_delivery,accepts_collection,default_prep_minutes,minimum_order_cents,compliance_documents_due_at,category_id,zone_id,auto_accept_volume_limit,max_active_orders,orders_paused,categories!vendors_category_id_fkey(id,name,emoji),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,catalogue_product_id,vendor_business_category_id,local_market_category_id,market_bundle_type,market_bundle_value,market_bundle_unit,livestock_category_id,livestock_color,ready_now,prep_minutes,deleted_at,product_images(path,sort_order))")
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true)
      .is("products.deleted_at", null)
      .order("sort_order", { referencedTable: "products", ascending: true })
      .order("business_name");
  const query = !demoEnabled ? vendorQuery.eq("is_demo", false) : vendorQuery;
  const { data, error } = await query;
  if (error) return Response.json({ error: "Could not load vendors." }, { status: 500 });
  const initialVendorIds = (data ?? []).map((vendor) => vendor.id);
  const { data: activeMemberships, error: membershipsError } = initialVendorIds.length
    ? await admin.from("vendor_category_memberships").select("vendor_id,category_id")
      .in("vendor_id", initialVendorIds).eq("status", "active")
    : { data: [], error: null };
  if (membershipsError) return Response.json({ error: "Could not load approved vendor categories." }, { status: 500 });
  const activeCategoryIdsByVendor = new Map<string, Set<string>>();
  for (const membership of activeMemberships ?? []) {
    const active = activeCategoryIdsByVendor.get(membership.vendor_id) ?? new Set<string>();
    active.add(membership.category_id);
    activeCategoryIdsByVendor.set(membership.vendor_id, active);
  }
  const vendorRows = (data ?? []).map((vendor) => ({
    ...vendor,
    products: (vendor.products ?? [])
      .filter((product) => Boolean(product.vendor_business_category_id
        && activeCategoryIdsByVendor.get(vendor.id)?.has(product.vendor_business_category_id))),
  })).filter((vendor) => (activeCategoryIdsByVendor.get(vendor.id)?.size ?? 0) > 0);
  const catalogueProductIds = vendorRows.flatMap((vendor) => (
    (vendor.products as { catalogue_product_id: string | null }[] | null) ?? []
  ).flatMap((product) => product.catalogue_product_id ? [product.catalogue_product_id] : []));
  const menuProductIds = vendorRows.flatMap((vendor) => (
    (vendor.products as { id: string }[] | null) ?? []
  ).map((product) => product.id));
  let catalogueProducts: CatalogueProductRow[];
  let menuProductSubcategoryIds: Map<string, string>;
  try {
    [catalogueProducts, menuProductSubcategoryIds] = await Promise.all([
      fetchCatalogueClassifications(admin, catalogueProductIds),
      fetchMenuProductSubcategoryIds(admin, menuProductIds),
    ]);
  } catch (error) {
    console.error("Could not load Browse product taxonomy.", error);
    return Response.json({ error: "Could not load Browse product categories." }, { status: 500 });
  }
  const visibleVendorIds = vendorRows.map((vendor) => vendor.id);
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
    const rootId = category.parent_id ?? category.id;
    if (!activeCategoryIdsByVendor.get(assignment.vendor_id)?.has(rootId)) continue;
    categoriesByVendor.set(assignment.vendor_id, [
      ...(categoriesByVendor.get(assignment.vendor_id) ?? []),
      { id: category.id, name: category.name, parent_id: category.parent_id },
    ]);
  }
  for (const membership of activeMemberships ?? []) {
    const category = categoriesById.get(membership.category_id);
    if (!category) continue;
    const current = categoriesByVendor.get(membership.vendor_id) ?? [];
    if (!current.some((item) => item.id === category.id)) {
      categoriesByVendor.set(membership.vendor_id, [...current, {
        id: category.id, name: category.name, parent_id: category.parent_id,
      }]);
    }
  }
  const now = Date.now();
  const visibilityTimestamp = new Date(now).toISOString();
  const [
    { data: activeVisibilityBookings, error: visibilityBookingError },
    { data: visibilityPlacements, error: visibilityPlacementError },
  ] = await Promise.all([
    admin.from("shop_visibility_bookings")
      .select("id,vendor_id,type,product_id,created_at")
      .eq("status", "active")
      .lte("starts_at", visibilityTimestamp)
      .gt("ends_at", visibilityTimestamp)
      .order("created_at", { ascending: true })
      .limit(200),
    admin.from("campaign_placements")
      .select("placement_type,anchor_section_id,max_advertisers,is_enabled")
      .eq("booking_tab", "shop_visibility")
      .eq("is_enabled", true),
  ]);
  if (visibilityBookingError) return Response.json({ error: "Could not load sponsored shop visibility." }, { status: 500 });
  if (visibilityPlacementError) return Response.json({ error: "Could not load shop visibility placements." }, { status: 500 });
  const paidVisibilityVendorIds = new Set((activeVisibilityBookings ?? [])
    .filter((booking) => (visibilityPlacements ?? []).some((placement) => placement.placement_type === booking.type))
    .map((booking) => booking.vendor_id));
  let visibleRows = vendorRows.filter((vendor) => !vendor.compliance_documents_due_at || Date.parse(vendor.compliance_documents_due_at) > now);
  const [statuses, { data: activeOrders, error: activeOrdersError }] = await Promise.all([
    Promise.all(visibleRows.map((vendor) => admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }))),
    visibleRows.length
      ? admin.from("orders").select("vendor_id").in("vendor_id", visibleRows.map((vendor) => vendor.id)).in("status", ["pending_payment", "confirmed", "awaiting_vendor", "preparing"])
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (statuses.some((status) => status.error)) return Response.json({ error: "Could not load vendor availability." }, { status: 500 });
  if (activeOrdersError) return Response.json({ error: "Could not load vendor order volume." }, { status: 500 });
  const { data: vendorHours, error: vendorHoursError } = visibleRows.length
    ? await admin.from("vendor_hours")
      .select("vendor_id,dow,open_time,close_time")
      .in("vendor_id", visibleRows.map((vendor) => vendor.id))
    : { data: [], error: null };
  if (vendorHoursError) return Response.json({ error: "Could not load vendor opening hours." }, { status: 500 });
  const openingHoursByVendor = new Map<string, { dow: number; open_time: string; close_time: string }[]>();
  for (const schedule of vendorHours ?? []) {
    openingHoursByVendor.set(schedule.vendor_id, [
      ...(openingHoursByVendor.get(schedule.vendor_id) ?? []),
      schedule,
    ]);
  }
  const withinHoursByVendor = new Map(visibleRows.map((vendor) => [
    vendor.id,
    isWithinOpeningHours(new Date(now), openingHoursByVendor.get(vendor.id) ?? []),
  ]));
  const zoneIds = [...new Set(visibleRows.flatMap((vendor) => vendor.zone_id ? [vendor.zone_id] : []))];
  const { data: lastOpenSnapshots, error: snapshotError } = zoneIds.length
    ? await admin.from("section_snapshots").select("zone_id,card_ids,captured_at")
      .eq("section_id", "all_stores").in("zone_id", zoneIds.map(String))
      .gte("captured_at", new Date(now - 24 * 60 * 60_000).toISOString())
    : { data: [], error: null };
  if (snapshotError) return Response.json({ error: "Could not load the last open shop snapshot." }, { status: 500 });
  const snapshotVendorIds = new Set((lastOpenSnapshots ?? []).flatMap((snapshot) => snapshot.card_ids.map(String)));
  const isOpenByVendor = new Map(visibleRows.map((vendor, index) => [vendor.id, statuses[index].data === true]));
  visibleRows = visibleRows.filter((vendor) => isOpenByVendor.get(vendor.id)
    || paidVisibilityVendorIds.has(vendor.id)
    || !vendor.zone_id
    || snapshotVendorIds.has(vendor.id)
    || isLocalMarketVendor(vendor));
  const nextOpenResults = await Promise.all(visibleRows.map((vendor) => {
    return isOpenByVendor.get(vendor.id)
    ? Promise.resolve({ data: null, error: null })
    : admin.rpc("vendor_next_open_at", { p_vendor: vendor.id });
  }));
  if (nextOpenResults.some((result) => result.error)) return Response.json({ error: "Could not load shop opening times." }, { status: 500 });
  const activeOrdersByVendor = new Map<string, number>();
  for (const order of activeOrders ?? []) activeOrdersByVendor.set(order.vendor_id, (activeOrdersByVendor.get(order.vendor_id) ?? 0) + 1);
  const orderLoadByVendor = new Map<string, ReturnType<typeof vendorOrderLoad>>();
  visibleRows = visibleRows.map((vendor, index) => {
    orderLoadByVendor.set(vendor.id, vendorOrderLoad(
      activeOrdersByVendor.get(vendor.id) ?? 0,
      vendor.auto_accept_volume_limit,
      vendor.max_active_orders,
    ));
    return {
      ...vendor,
      is_open: isOpenByVendor.get(vendor.id) === true,
      within_opening_hours: withinHoursByVendor.get(vendor.id) === true,
      next_open_at: nextOpenResults[index].data,
    };
  });
  const nearbyStockByCatalogue = new Map<string, number>();
  const distanceByVendor = new Map<string, number>();
  if (hasLocation && visibleRows.length) {
    const [{ data: pins, error: pinError }, { data: radiusSetting, error: radiusError }] = await Promise.all([
      admin.from("vendor_pin_v")
        .select("vendor_id,lat,lng").in("vendor_id", visibleRows.map((vendor) => vendor.id)),
      admin.from("platform_settings").select("value").eq("key", "discovery_radius_m").maybeSingle(),
    ]);
    if (pinError) return Response.json({ error: "Could not load nearby shops." }, { status: 500 });
    if (radiusError) return Response.json({ error: "Could not load the nearby shop radius." }, { status: 500 });
    for (const pin of pins ?? []) {
      distanceByVendor.set(pin.vendor_id, haversineM({ lat, lng }, { lat: pin.lat, lng: pin.lng }));
    }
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
  const { data: rankingRows, error: rankingError } = await admin.rpc("market_current_listing_rankings", {
    p_product_ids: productIds,
    p_vendor_ids: visibleRows.map((vendor) => vendor.id),
  });
  if (rankingError) {
    console.error("Could not load daily marketplace ranking scores.", rankingError);
    return Response.json({ error: "Could not load daily marketplace rankings." }, { status: 500 });
  }
  const { data: popularShopMetricRows, error: popularShopMetricsError } = await admin.rpc("market_current_shop_popular_metrics", {
    p_vendor_ids: visibleRows.map((vendor) => vendor.id),
  });
  if (popularShopMetricsError) {
    console.error("Could not load Popular near you shop metrics.", popularShopMetricsError);
    return Response.json({ error: "Could not load Popular near you shop rankings." }, { status: 500 });
  }
  const popularShopMetricsByVendor = new Map<string, {
    localOrderVolume: number;
    shopRating: number;
    onTimePrepPercentage: number;
  }>();
  for (const row of (popularShopMetricRows ?? []) as PopularShopMetricRow[]) {
    popularShopMetricsByVendor.set(row.vendor_id, {
      localOrderVolume: Number(row.local_order_volume),
      shopRating: Number(row.shop_rating),
      onTimePrepPercentage: Number(row.on_time_prep_percentage),
    });
  }
  const productRankingScores = new Map<string, number>();
  const vendorRankingScores = new Map<string, number>();
  const productRankingRanks = new Map<string, number>();
  const vendorRankingRanks = new Map<string, number>();
  for (const row of rankingRows ?? []) {
    const score = Number(row.ranking_score);
    const rank = Number(row.rank);
    if (row.entity_type === "product") {
      if (Number.isFinite(score)) productRankingScores.set(row.entity_id, score);
      if (Number.isInteger(rank) && rank > 0) productRankingRanks.set(row.entity_id, rank);
    }
    if (row.entity_type === "vendor") {
      if (Number.isFinite(score)) vendorRankingScores.set(row.entity_id, score);
      if (Number.isInteger(rank) && rank > 0) vendorRankingRanks.set(row.entity_id, rank);
    }
  }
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
      getActiveVendorPromotions(visibleRows.map((vendor) => vendor.id), admin),
      getActiveDiscountCodePromotions(visibleRows.map((vendor) => vendor.id), admin),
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
  const catalogueSubcategoryById = new Map((catalogueSubcategories ?? []).map((subcategory) => [subcategory.id, subcategory]));
  const catalogueProductById = new Map(catalogueProducts.map((product) => [product.id, product]));
  const catalogueClassificationById = new Map(catalogueProducts.map((product) => [product.id, {
    departmentId: product.department_id as string | null,
    departmentName: catalogueDepartmentById.get(product.department_id as string)?.name ?? null,
    categoryId: product.category_id as string | null,
    categoryName: catalogueCategoryById.get(product.category_id as string)?.name ?? null,
    subcategoryId: product.subcategory_id,
    subcategoryName: catalogueSubcategoryById.get(product.subcategory_id ?? "")?.name ?? null,
  }]));
  const reviewStatsResults = await Promise.allSettled(visibleRows.map((vendor) => getReviewStats(admin, "shop", vendor.id)));
  const failedReviewStats = reviewStatsResults.find((result) => result.status === "rejected");
  if (failedReviewStats?.status === "rejected") {
    console.error("Could not load marketplace shop reviews.", failedReviewStats.reason);
    return Response.json({ error: "Could not load shop ratings." }, { status: 500 });
  }
  const reviewStatsByVendorIndex = reviewStatsResults.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  const vendors = visibleRows.map((vendor, index) => {
    const logoPath = vendor.logo_path as string | null;
    const coverPath = vendor.cover_path as string | null;
    const promotion = promotionByVendor.get(vendor.id);
    const reviewStats = reviewStatsByVendorIndex[index];
    return {
      ...vendor,
      average_rating: reviewStats.averageRating,
      review_count: reviewStats.reviewCount,
      distance_m: distanceByVendor.get(vendor.id) ?? null,
      minimum_order_cents: effectiveMinimumOrderCents(vendor.minimum_order_cents, vendor.category_id, categories ?? []),
      logo: catalogImageUrl(logoPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      cover: catalogImageUrl(coverPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      categories: categoriesByVendor.get(vendor.id) ?? [],
      category: (() => {
        if (!vendor.category_id || !activeCategoryIdsByVendor.get(vendor.id)?.has(vendor.category_id)) return null;
        const category = oneRelation(vendor.categories);
        return category ? { ...category, parent_id: categories?.find((row) => row.id === vendor.category_id)?.parent_id ?? null } : null;
      })(),
      promotionLabel: discountByVendor.get(vendor.id) ?? promotion?.name ?? null,
      high_volume: orderLoadByVendor.get(vendor.id)?.highVolume ?? false,
      capacity_reached: orderLoadByVendor.get(vendor.id)?.capacityReached ?? false,
      ranking_score: vendorRankingScores.get(vendor.id) ?? null,
      ranking_rank: vendorRankingRanks.get(vendor.id) ?? null,
      popular_shop_score: (() => {
        const metrics = popularShopMetricsByVendor.get(vendor.id);
        if (!metrics) return null;
        const distanceKm = (distanceByVendor.get(vendor.id) ?? 0) / 1_000;
        return metrics.localOrderVolume * 0.4
          + metrics.shopRating * 0.3
          + metrics.onTimePrepPercentage * 0.2
          - distanceKm * 0.1;
      })(),
      popular_shop_rating: popularShopMetricsByVendor.get(vendor.id)?.shopRating ?? null,
      products: ((vendor.products as {
        id: string;
        name: string;
        description: string | null;
        menu_category: string | null;
        price_cents: number;
        is_available: boolean;
        track_stock: boolean;
        stock_count: number | null;
        catalogue_product_id: string | null;
        vendor_business_category_id: string | null;
        local_market_category_id: string | null;
        market_bundle_type: string | null;
        market_bundle_value: number | string | null;
        market_bundle_unit: string | null;
        livestock_category_id?: string | null;
        livestock_color?: "white" | "brown" | null;
        ready_now: boolean;
        prep_minutes: number | null;
        deleted_at: string | null;
        product_images?: { path: string; sort_order: number }[];
      }[] | null) ?? []).filter((product) => !product.deleted_at
        && (!product.catalogue_product_id || catalogueProductById.has(product.catalogue_product_id))).map((product) => {
        const catalogueProduct = product.catalogue_product_id
          ? catalogueProductById.get(product.catalogue_product_id)
          : null;
        const catalogueClassification = product.catalogue_product_id
          ? catalogueClassificationById.get(product.catalogue_product_id)
          : null;
        const menuSubcategoryId = product.catalogue_product_id
          ? null
          : menuProductSubcategoryIds.get(product.id) ?? null;
        const menuSubcategory = catalogueSubcategoryById.get(menuSubcategoryId ?? "");
        const menuCategory = menuSubcategory
          ? catalogueCategoryById.get(menuSubcategory.category_id)
          : null;
        const categoryId = menuCategory?.id ?? catalogueClassification?.categoryId ?? null;
        const departmentId = menuCategory?.department_id ?? catalogueClassification?.departmentId ?? null;
        const categoryName = menuCategory?.name ?? catalogueClassification?.categoryName ?? null;
        const departmentName = catalogueDepartmentById.get(departmentId ?? "")?.name
          ?? catalogueClassification?.departmentName
          ?? null;
        const localMarketCategory = product.local_market_category_id
          ? categoriesById.get(product.local_market_category_id)
          : null;
        const localMarketParentCategory = localMarketCategory?.parent_id
          ? categoriesById.get(localMarketCategory.parent_id)
          : null;
        const livestockCategory = product.livestock_category_id
          ? categoriesById.get(product.livestock_category_id)
          : null;
        return {
          id: product.id,
          name: catalogueProduct?.name ?? product.name,
          description: product.catalogue_product_id ? catalogueProduct?.description ?? null : product.description,
          menu_category: product.catalogue_product_id
            ? categoryName ?? departmentName ?? "Other"
            : product.menu_category ?? "Other",
          brand: catalogueProduct?.brand ?? null,
          size_label: catalogueProduct?.size_label ?? null,
          catalogue_department_id: departmentId,
          catalogue_department_name: departmentName,
          catalogue_category_id: categoryId,
          catalogue_category_name: categoryName,
          catalogue_subcategory_id: menuSubcategoryId ?? catalogueClassification?.subcategoryId ?? null,
          catalogue_subcategory_name: menuSubcategory?.name ?? catalogueClassification?.subcategoryName ?? null,
          local_market_category_id: product.local_market_category_id,
          local_market_category_name: localMarketCategory?.name ?? null,
          local_market_parent_category_id: localMarketParentCategory?.id ?? null,
          local_market_parent_category_name: localMarketParentCategory?.name ?? null,
          market_bundle_type: product.market_bundle_type,
          market_bundle_value: product.market_bundle_value,
          market_bundle_unit: product.market_bundle_unit,
          livestock_category_id: product.livestock_category_id ?? null,
          livestock_category_name: livestockCategory?.name ?? null,
          livestock_category_slug: livestockCategory?.slug ?? null,
          livestock_color: product.livestock_color ?? null,
          price_cents: catalogueProduct?.price_cents ?? product.price_cents,
          track_stock: product.track_stock,
          stock_count: product.track_stock ? product.stock_count : null,
          nearby_stock_count: hasLocation && product.catalogue_product_id
            ? nearbyStockByCatalogue.get(product.catalogue_product_id) ?? 0
            : null,
          prep_minutes: product.prep_minutes ?? vendor.default_prep_minutes,
          ready_now: product.ready_now,
          is_available: product.is_available,
          isRestricted: categoriesById.get(product.vendor_business_category_id ?? "")?.is_restricted === true,
          order_count: popularity.get(product.id) ?? 0,
          ranking_score: productRankingScores.get(product.id) ?? null,
          ranking_rank: productRankingRanks.get(product.id) ?? null,
          image: catalogueProduct?.image_path
            ? catalogImageUrl(catalogueProduct.image_path, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl)
            : catalogImageUrl(product.product_images?.sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
          promotionLabel: discountByProduct.get(product.id) ?? promotionByProduct.get(product.id) ?? null,
        };
      }),
    };
  });
  const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
  const visibilitySlots: {
    id: string;
    type: string;
    anchor_section_id: string;
    vendor_id: string;
    product_id?: string;
    limit?: number;
  }[] = [];
  const collectionVendorIds = new Set<string>();
  for (const booking of activeVisibilityBookings ?? []) {
    const vendor = vendorById.get(booking.vendor_id);
    if (!vendor) continue;
    const anchors = (visibilityPlacements ?? []).filter((placement) => placement.placement_type === booking.type);
    if (booking.type === "sponsored_collection") {
      collectionVendorIds.add(booking.vendor_id);
      continue;
    }
    for (const placement of anchors) {
      if (booking.type === "featured_store_card") {
        visibilitySlots.push({
          id: `${booking.id}:${placement.anchor_section_id}`,
          type: booking.type,
          anchor_section_id: placement.anchor_section_id,
          vendor_id: booking.vendor_id,
          limit: placement.max_advertisers,
        });
        continue;
      }
      if (booking.type !== "sponsored_product") continue;
      const eligibleProducts = vendor.products.filter((product) => {
        if (!product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0)) return false;
        const searchable = `${product.name} ${product.menu_category} ${product.catalogue_department_name ?? ""} ${product.catalogue_category_name ?? ""}`.toLowerCase();
        if (placement.anchor_section_id === "popular_near_you") return true;
        if (placement.anchor_section_id === "kotas_near_you") return /\bkota\b/.test(searchable);
        if (placement.anchor_section_id === "wings") return /\bwing(s)?\b/.test(searchable);
        if (placement.anchor_section_id === "fresh_bakes") return /bake|bread|cake|muffin/.test(searchable);
        if (placement.anchor_section_id === "gardens_local_market") return /garden|produce|vegetable|fruit|plant/.test(searchable);
        return false;
      }).sort((a, b) => b.order_count - a.order_count);
      const sponsoredProduct = booking.product_id
        ? eligibleProducts.find((product) => product.id === booking.product_id)
        : eligibleProducts[0];
      if (sponsoredProduct) visibilitySlots.push({
        id: `${booking.id}:${placement.anchor_section_id}`,
        type: booking.type,
        anchor_section_id: placement.anchor_section_id,
        vendor_id: booking.vendor_id,
        product_id: sponsoredProduct.id,
        limit: placement.max_advertisers,
      });
    }
  }
  const collectionProducts = [...collectionVendorIds].flatMap((vendorId) => {
    const vendor = vendorById.get(vendorId);
    return (vendor?.products ?? [])
      .filter((product) => product.is_available && (!product.track_stock || (product.stock_count ?? 0) > 0)
        && /braai|grill|meat|wings|kota/i.test(`${product.name} ${product.menu_category}`))
      .map((product) => ({ vendorId, product }));
  }).sort((a, b) => b.product.order_count - a.product.order_count).slice(0, 5);
  if (collectionProducts.length > 0) {
    const collectionLimit = (visibilityPlacements ?? []).find((placement) => placement.anchor_section_id === "sponsored_collection_anchor")?.max_advertisers ?? 5;
    for (const { vendorId, product } of collectionProducts) visibilitySlots.push({
      id: `collection:${product.id}`,
      type: "sponsored_collection",
      anchor_section_id: "sponsored_collection_anchor",
      vendor_id: vendorId,
      product_id: product.id,
      limit: collectionLimit,
    });
  }
  const slotsByAnchor = new Map<string, typeof visibilitySlots>();
  for (const slot of visibilitySlots) {
    const anchorSlots = slotsByAnchor.get(slot.anchor_section_id) ?? [];
    anchorSlots.push(slot);
    slotsByAnchor.set(slot.anchor_section_id, anchorSlots);
  }
  const cappedVisibilitySlots = [...slotsByAnchor.values()].flatMap((slots) => {
    const limit = Math.max(0, Math.min(slots[0]?.limit ?? slots.length, slots[0]?.anchor_section_id === "sponsored_collection_anchor" ? 5 : 2));
    return slots.slice(0, limit);
  });
  const categoriesForBrowsing = marketBrowseCategories(
    (categories ?? []).map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      parent_id: category.parent_id,
    })),
    catalogueDepartments.map((department) => ({
      id: department.id,
      name: department.name,
      sort_order: department.sort_order,
    })),
    catalogueCategories.map((category) => ({
      id: category.id,
      department_id: category.department_id,
      name: category.name,
      sort_order: category.sort_order,
    })),
    catalogueSubcategories.map((subcategory) => ({
      id: subcategory.id,
      category_id: subcategory.category_id,
      name: subcategory.name,
      sort_order: subcategory.sort_order,
    })),
  );
  return Response.json({ vendors, categories: categoriesForBrowsing, popularItemsAvailable, shopVisibility: cappedVisibilitySlots }, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
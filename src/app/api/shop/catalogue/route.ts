import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { catalogImageUrl } from "@/lib/catalog-images";
import { aggregateShopCatalogueStock, type ShopCatalogueStockEntry } from "@/lib/shop-catalogue-stock";
import { estimateShopSchedule, isMissingScheduledShopSchema, type ShopQueueOrder, type ShopVendorHours } from "@/lib/shop-scheduling";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";
import {
  isMissingShopCatalogueProductSubcategoryColumn,
  isMissingShopCatalogueProductAttributesColumn,
  isMissingShopCatalogueSubcategoriesTable,
} from "@/lib/shop-catalogue-schema";

export const dynamic = "force-dynamic";
const cacheHeaders = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

type CatalogueProduct = {
  id: string;
  name: string;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  price_cents: number;
  image_path: string | null;
  department_id: string | null;
  category_id: string | null;
  subcategory_id?: string | null;
  attributes?: Record<string, string | string[]>;
};

type ShopVendorRow = {
  id: string;
  slug: string;
  business_name: string;
  is_store_active: boolean;
  orders_paused: boolean;
  department?: string | null;
  default_prep_minutes?: number;
};

type VendorCatalogueProduct = {
  id: string;
  vendor_id: string;
  catalogue_product_id: string;
  stock_count: number;
  vendor_business_category_id: string | null;
};

type ElectronicsProduct = {
  id: string;
  vendor_id: string;
  name: string;
  description: string | null;
  barcode: string | null;
  price_cents: number;
  department_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  vendor_business_category_id: string | null;
  attributes: Record<string, unknown> | null;
  track_stock: boolean;
  stock_count: number | null;
  product_images: { path: string; sort_order: number }[] | null;
};

async function fetchCatalogueProducts(admin: ReturnType<typeof supabaseAdmin>, catalogueProductIds: string[]): Promise<CatalogueProduct[]> {
  const pageSize = 500;
  const rows: CatalogueProduct[] = [];
  const ids = [...new Set(catalogueProductIds)];
  for (let offset = 0; offset < ids.length; offset += pageSize) {
    const { data, error } = await admin.from("shop_catalogue_products")
      .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,subcategory_id,attributes,is_active")
      .eq("is_active", true)
      .in("id", ids.slice(offset, offset + pageSize));
    if (isMissingShopCatalogueProductSubcategoryColumn(error)) {
      const legacyResult = await admin.from("shop_catalogue_products")
        .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,attributes,is_active")
        .eq("is_active", true)
        .in("id", ids.slice(offset, offset + pageSize));
      if (isMissingShopCatalogueProductAttributesColumn(legacyResult.error)) {
        const olderResult = await admin.from("shop_catalogue_products")
          .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,is_active")
          .eq("is_active", true).in("id", ids.slice(offset, offset + pageSize));
        if (olderResult.error) throw olderResult.error;
        rows.push(...((olderResult.data ?? []).map((product) => ({ ...product, attributes: {} })) as CatalogueProduct[]));
      } else {
        if (legacyResult.error) throw legacyResult.error;
        rows.push(...((legacyResult.data ?? []).map((product) => ({ ...product, subcategory_id: null })) as CatalogueProduct[]));
      }
      continue;
    }
    if (isMissingShopCatalogueProductAttributesColumn(error)) {
      const legacyResult = await admin.from("shop_catalogue_products")
        .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,subcategory_id,is_active")
        .eq("is_active", true).in("id", ids.slice(offset, offset + pageSize));
      if (isMissingShopCatalogueProductSubcategoryColumn(legacyResult.error)) {
        const olderResult = await admin.from("shop_catalogue_products")
          .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,is_active")
          .eq("is_active", true).in("id", ids.slice(offset, offset + pageSize));
        if (olderResult.error) throw olderResult.error;
        rows.push(...((olderResult.data ?? []).map((product) => ({ ...product, subcategory_id: null, attributes: {} })) as CatalogueProduct[]));
      } else {
        if (legacyResult.error) throw legacyResult.error;
        rows.push(...((legacyResult.data ?? []).map((product) => ({ ...product, attributes: {} })) as CatalogueProduct[]));
      }
      continue;
    }
    if (error) throw error;
    rows.push(...((data ?? []) as CatalogueProduct[]));
  }
  return rows;
}

async function fetchAvailableVendorCatalogueProducts(
  admin: ReturnType<typeof supabaseAdmin>,
): Promise<VendorCatalogueProduct[]> {
  const pageSize = 1000;
  const rows: VendorCatalogueProduct[] = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await admin.from("products")
      .select("id,vendor_id,catalogue_product_id,stock_count,vendor_business_category_id")
      .not("catalogue_product_id", "is", null)
      .eq("is_available", true)
      .eq("track_stock", true)
      .is("deleted_at", null)
      .order("id")
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as VendorCatalogueProduct[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function GET(request: Request) {
  if (!hasSupabaseEnv()) return NextResponse.json({ products: [], departments: [], categories: [] });
  const params = new URL(request.url).searchParams;
  const page = Math.max(0, Number.parseInt(params.get("page") ?? "0", 10) || 0);
  const pageSize = Math.min(500, Math.max(1, Number.parseInt(params.get("pageSize") ?? "24", 10) || 24));

  const admin = supabaseAdmin({ signal: AbortSignal.timeout(15_000) });
  const [departmentResult, categoryResult, subcategoryResult] = await Promise.all([
    fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
      .select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
    fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
      .select("id,department_id,slug,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
    fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
      .select("id,category_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
  ]);
  const subcategories = isMissingShopCatalogueSubcategoriesTable(subcategoryResult.error) ? [] : subcategoryResult.data;
  if (departmentResult.error || categoryResult.error
    || (subcategoryResult.error && !isMissingShopCatalogueSubcategoriesTable(subcategoryResult.error))) {
    console.error("Could not load Shop catalogue departments, categories or subcategories.", {
      departmentError: departmentResult.error,
      categoryError: categoryResult.error,
      subcategoryError: subcategoryResult.error,
    });
    return NextResponse.json({ error: "Could not load shop catalogue." }, { status: 500 });
  }
  const departments = departmentResult.data;
  const categories = categoryResult.data;

  let menuProducts: VendorCatalogueProduct[];
  try {
    menuProducts = await fetchAvailableVendorCatalogueProducts(admin);
  } catch (error) {
    console.error("Could not load Shop vendor catalogue stock.", error);
    return NextResponse.json({ error: "Could not load shop products." }, { status: 500 });
  }
  const electronicsDepartment = departmentResult.data.find((department) => department.name === "Electronics & Accessories");
  let electronicsProducts: ElectronicsProduct[] = [];
  if (electronicsDepartment) {
    const { data, error } = await fetchAllPages((from, to) => admin.from("products")
      .select("id,vendor_id,name,description,barcode,price_cents,department_id,category_id,subcategory_id,vendor_business_category_id,attributes,track_stock,stock_count,product_images(path,sort_order)")
      .eq("department_id", electronicsDepartment.id)
      .is("catalogue_product_id", null)
      .is("local_market_listing_id", null)
      .is("local_market_category_id", null)
      .eq("is_available", true)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .range(from, to));
    if (error) {
      console.error("Could not load direct Electronics & Accessories listings.", error);
      return NextResponse.json({ error: "Could not load Electronics & Accessories products." }, { status: 500 });
    }
    electronicsProducts = ((data ?? []) as ElectronicsProduct[])
      .filter((product) => !product.track_stock || (product.stock_count ?? 0) > 0);
  }
  const candidateVendorIds = [...new Set([
    ...menuProducts.map((product) => product.vendor_id),
    ...electronicsProducts.map((product) => product.vendor_id),
  ])];
  const { data: activeMemberships, error: membershipError } = candidateVendorIds.length
    ? await admin.from("vendor_category_memberships").select("vendor_id,category_id")
      .in("vendor_id", candidateVendorIds).eq("status", "active")
    : { data: [], error: null };
  if (membershipError) {
    console.error("Could not load active vendor categories for Shop products.", membershipError);
    return NextResponse.json({ error: "Could not load shop category access." }, { status: 500 });
  }
  const { data: businessCategories, error: businessCategoriesError } = await admin.from("categories")
    .select("id,is_restricted");
  if (businessCategoriesError) {
    console.error("Could not load restricted category flags for Shop products.", businessCategoriesError);
    return NextResponse.json({ error: "Could not load shop category access." }, { status: 500 });
  }
  const restrictedCategoryIds = new Set((businessCategories ?? [])
    .filter((category) => category.is_restricted).map((category) => category.id));
  const activeCategoryIdsByVendor = new Map<string, Set<string>>();
  for (const membership of activeMemberships ?? []) {
    const active = activeCategoryIdsByVendor.get(membership.vendor_id) ?? new Set<string>();
    active.add(membership.category_id);
    activeCategoryIdsByVendor.set(membership.vendor_id, active);
  }
  menuProducts = menuProducts.filter((product) => Boolean(product.vendor_business_category_id
    && activeCategoryIdsByVendor.get(product.vendor_id)?.has(product.vendor_business_category_id)));
  electronicsProducts = electronicsProducts.filter((product) => Boolean(product.vendor_business_category_id
    && activeCategoryIdsByVendor.get(product.vendor_id)?.has(product.vendor_business_category_id)));
  const vendorIds = [...new Set([
    ...menuProducts.map((product) => product.vendor_id),
    ...electronicsProducts.map((product) => product.vendor_id),
  ])];
  if (!vendorIds.length) {
    return NextResponse.json({ products: [], departments: departmentResult.data, categories: categoryResult.data, subcategories }, { headers: cacheHeaders });
  }
  let catalogue: CatalogueProduct[];
  try {
    catalogue = await fetchCatalogueProducts(admin, menuProducts.map((product) => product.catalogue_product_id));
  } catch (error) {
    console.error("Could not load Shop catalogue products.", error);
    return NextResponse.json({ error: "Could not load shop products." }, { status: 500 });
  }
  const catalogueById = new Map(catalogue.map((product) => [product.id, product]));
  const demoEnabled = demoVendorsEnabled();
  let vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,is_store_active,orders_paused,department,default_prep_minutes")
    .in("id", vendorIds)
    .in("status", ["active", "proxy_approved"])
    .eq("is_store_active", true)
    .eq("orders_paused", false);
  if (!demoEnabled) vendorQuery = vendorQuery.eq("is_demo", false);
  const vendorsWithDepartment = await vendorQuery;
  let vendorRows: ShopVendorRow[];
  if (vendorsWithDepartment.error) {
    let fallbackQuery = admin.from("vendors")
      .select("id,slug,business_name,is_store_active,orders_paused")
      .in("id", vendorIds)
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true)
      .eq("orders_paused", false);
    if (!demoEnabled) fallbackQuery = fallbackQuery.eq("is_demo", false);
    const vendorsFallback = await fallbackQuery;
    if (vendorsFallback.error) {
      console.error("Could not load Shop vendors.", vendorsFallback.error);
      return NextResponse.json({ error: "Could not load shop partners." }, { status: 500 });
    }
    vendorRows = (vendorsFallback.data ?? []) as ShopVendorRow[];
  } else {
    vendorRows = (vendorsWithDepartment.data ?? []) as ShopVendorRow[];
  }
  const [statusResults, businessStatusResults] = await Promise.all([
    Promise.all(vendorRows.map((vendor) => admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }))),
    Promise.all(vendorRows.map((vendor) => admin.rpc("vendor_business_open_now", { p_vendor: vendor.id }))),
  ]);
  if (statusResults.some((status) => status.error) || businessStatusResults.some((status) => status.error)) {
    console.error("Could not load Shop vendor availability.", [
      ...statusResults.filter((status) => status.error),
      ...businessStatusResults.filter((status) => status.error),
    ]);
    return NextResponse.json({ error: "Could not load shop availability." }, { status: 500 });
  }
  const vendorsById = new Map(vendorRows
    .filter((vendor) => vendor.department !== "food")
    .map((vendor) => [vendor.id, vendor]));
  const eligibleVendorIds = [...vendorsById.keys()];
  if (!eligibleVendorIds.length) {
    return NextResponse.json({ products: [], departments: departments ?? [], categories: categories ?? [], subcategories });
  }
  const [{ data: vendorHours, error: hoursError }, queueResult] = await Promise.all([
    admin.from("vendor_hours").select("vendor_id,dow,open_time,close_time").in("vendor_id", eligibleVendorIds),
    admin.from("orders").select("vendor_id,status,prep_minutes,ready_eta,awaiting_since,created_at,scheduled_release_at")
      .in("vendor_id", eligibleVendorIds).in("status", ["confirmed", "awaiting_vendor", "preparing", "scheduled"]),
  ]);
  if (hoursError) {
    console.error("Could not load Shop opening hours.", hoursError);
    return NextResponse.json({ error: "Could not load shop availability." }, { status: 500 });
  }
  type ShopQueueRow = ShopQueueOrder & { vendor_id: string };
  let queueRows: ShopQueueRow[] = (queueResult.data ?? []).map((row) => ({
    vendor_id: row.vendor_id,
    status: row.status,
    prep_minutes: row.prep_minutes,
    ready_eta: row.ready_eta,
    awaiting_since: row.awaiting_since,
    created_at: row.created_at,
    scheduled_release_at: row.scheduled_release_at,
  }));
  let schedulingSupported = true;
  if (queueResult.error) {
    if (!isMissingScheduledShopSchema(queueResult.error)) {
      console.error("Could not load scheduled Shop orders.", queueResult.error);
      return NextResponse.json({ error: "Could not load shop availability." }, { status: 500 });
    }

    console.warn("Scheduled Shop migration is not applied; showing products without schedule estimates.");
    const { data: legacyQueue, error: legacyQueueError } = await admin.from("orders")
      .select("vendor_id,status,prep_minutes,ready_eta,awaiting_since,created_at")
      .in("vendor_id", eligibleVendorIds).in("status", ["confirmed", "awaiting_vendor", "preparing"]);
    if (legacyQueueError) {
      console.error("Could not load Shop order queue.", legacyQueueError);
      return NextResponse.json({ error: "Could not load shop availability." }, { status: 500 });
    }
    queueRows = (legacyQueue ?? []).map((row) => ({ ...row, scheduled_release_at: null }));
    schedulingSupported = false;
  }
  const hoursByVendor = new Map<string, ShopVendorHours[]>();
  for (const row of vendorHours ?? []) {
    const hours = hoursByVendor.get(row.vendor_id) ?? [];
    hours.push({ dow: row.dow, open_time: row.open_time, close_time: row.close_time });
    hoursByVendor.set(row.vendor_id, hours);
  }
  const queueByVendor = new Map<string, ShopQueueOrder[]>();
  for (const row of queueRows) {
    const queue = queueByVendor.get(row.vendor_id) ?? [];
    queue.push({
      status: row.status,
      prep_minutes: row.prep_minutes,
      ready_eta: row.ready_eta,
      awaiting_since: row.awaiting_since,
      created_at: row.created_at,
      scheduled_release_at: row.scheduled_release_at,
    });
    queueByVendor.set(row.vendor_id, queue);
  }
  const availabilityByVendor = new Map(vendorRows.map((vendor, index) => {
    const schedule = schedulingSupported && vendorsById.has(vendor.id)
      ? estimateShopSchedule(new Date(), hoursByVendor.get(vendor.id) ?? [], queueByVendor.get(vendor.id) ?? [], vendor.default_prep_minutes ?? 20)
      : null;
    return [vendor.id, {
      openNow: statusResults[index].data === true,
      businessOpenNow: businessStatusResults[index].data === true,
      scheduledReleaseAt: schedule?.releaseAt.toISOString() ?? null,
      estimatedDeliveryAt: schedule?.deliveryAt.toISOString() ?? null,
    }];
  }));
  const popularity = new Map<string, number>();
  const eligibleMenuProductIds = menuProducts
    .filter((menuProduct) => vendorsById.has(menuProduct.vendor_id))
    .map((menuProduct) => menuProduct.id);
  const popularProductIds = [
    ...eligibleMenuProductIds,
    ...electronicsProducts.filter((product) => vendorsById.has(product.vendor_id)).map((product) => product.id),
  ];
  if (popularProductIds.length) {
    const { data: popularProducts, error: popularityError } = await admin.rpc("market_popular_products", {
      p_product_ids: popularProductIds,
    });
    if (popularityError) {
      console.error("Could not load Shop catalogue popularity.", popularityError);
    } else {
      for (const product of popularProducts ?? []) {
        popularity.set(product.product_id, Number(product.order_count));
      }
    }
  }
  const sortedMenuProducts = menuProducts.slice().sort((a, b) => {
    const aAvailability = availabilityByVendor.get(a.vendor_id);
    const bAvailability = availabilityByVendor.get(b.vendor_id);
    if (aAvailability?.openNow !== bAvailability?.openNow) return aAvailability?.openNow ? -1 : 1;
    const aDelivery = aAvailability?.estimatedDeliveryAt;
    const bDelivery = bAvailability?.estimatedDeliveryAt;
    if (aDelivery && bDelivery && aDelivery !== bDelivery) return aDelivery.localeCompare(bDelivery);
    if (aDelivery && !bDelivery) return -1;
    if (!aDelivery && bDelivery) return 1;
    return b.stock_count - a.stock_count;
  });
  const departmentsById = new Map((departments ?? []).map((department) => [department.id, department]));
  const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));
  const subcategoriesById = new Map((subcategories ?? []).map((subcategory) => [subcategory.id, subcategory]));
  const menuProductById = new Map(menuProducts.map((menuProduct) => [menuProduct.id, menuProduct]));
  const stockEntries: ShopCatalogueStockEntry[] = sortedMenuProducts.flatMap((menuProduct) => {
    const catalogueProduct = catalogueById.get(menuProduct.catalogue_product_id);
    const vendor = vendorsById.get(menuProduct.vendor_id);
    if (!catalogueProduct || !vendor) return [];
    return [{
      product: catalogueProduct,
      vendorId: vendor.id,
      menuProductId: menuProduct.id,
      stockCount: menuProduct.stock_count,
      orderCount: popularity.get(menuProduct.id) ?? 0,
    }];
  });
  const products = aggregateShopCatalogueStock(stockEntries).flatMap((aggregate) => {
    const product = aggregate.product;
    const vendor = vendorsById.get(aggregate.vendorId);
    if (!vendor) return [];
    const department = departmentsById.get(product.department_id ?? "");
    const category = categoriesById.get(product.category_id ?? "");
    const imagePath = product.image_path;
    const availability = availabilityByVendor.get(vendor.id);
    return [{
      id: product.id,
      name: product.name,
      brand: product.brand,
      sizeLabel: product.size_label,
      barcode: product.barcode,
      priceCents: product.price_cents,
      image: catalogImageUrl(imagePath, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl),
      departmentId: product.department_id,
      departmentName: department?.name ?? null,
      categoryId: product.category_id,
      categoryName: category?.name ?? null,
      subcategoryId: product.subcategory_id ?? null,
      subcategoryName: subcategoriesById.get(product.subcategory_id ?? "")?.name ?? null,
      attributes: {
        ...(product.attributes ?? {}),
        ...(product.brand ? { brand: product.brand } : {}),
        ...(product.size_label ? { size: product.size_label } : {}),
      },
      isAlcoholic: isAlcoholicShopText(`${product.name} ${department?.name ?? ""} ${category?.name ?? ""}`),
      isRestricted: restrictedCategoryIds.has(menuProductById.get(aggregate.menuProductId)?.vendor_business_category_id ?? ""),
      combinedStock: aggregate.combinedStock,
      orderCount: aggregate.orderCount,
      partnerCount: aggregate.partnerCount,
      selectedVendorStock: aggregate.selectedVendorStock,
      availableNow: availability?.openNow ?? false,
      businessOpenNow: availability?.businessOpenNow ?? false,
      scheduledReleaseAt: availability?.scheduledReleaseAt ?? null,
      estimatedDeliveryAt: availability?.estimatedDeliveryAt ?? null,
      vendorId: vendor.id,
      vendorSlug: vendor.slug,
      vendorName: vendor.business_name,
      menuProductId: aggregate.menuProductId,
    }];
  });
  const electronicsListings = electronicsProducts.flatMap((product) => {
    const vendor = vendorsById.get(product.vendor_id);
    if (!vendor) return [];
    const category = categoriesById.get(product.category_id ?? "");
    const department = departmentsById.get(product.department_id ?? "");
    const productType = subcategoriesById.get(product.subcategory_id ?? "");
    const attributes = product.attributes ?? {};
    const stock = product.track_stock ? product.stock_count ?? 0 : 50;
    const photo = product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0];
    const imagePath = photo?.path ?? null;
    const fallbackImage = typeof attributes.imageUrl === "string" && attributes.imageUrl.startsWith("https://")
      ? attributes.imageUrl
      : null;
    const availability = availabilityByVendor.get(vendor.id);
    return [{
      id: product.id,
      name: product.name,
      brand: typeof attributes.brand === "string" ? attributes.brand : null,
      sizeLabel: typeof attributes.modelName === "string" ? attributes.modelName : null,
      barcode: product.barcode,
      priceCents: product.price_cents,
      image: imagePath
        ? catalogImageUrl(imagePath, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl)
        : fallbackImage,
      departmentId: product.department_id,
      departmentName: department?.name ?? null,
      categoryId: product.category_id,
      categoryName: category?.name ?? null,
      subcategoryId: product.subcategory_id,
      subcategoryName: productType?.name ?? null,
      attributes: {
        ...attributes,
        ...(productType ? { productType: productType.name } : {}),
      },
      combinedStock: stock,
      orderCount: popularity.get(product.id) ?? 0,
      partnerCount: 1,
      selectedVendorStock: stock,
      stockTracked: product.track_stock,
      availableNow: availability?.openNow ?? false,
      businessOpenNow: availability?.businessOpenNow ?? false,
      scheduledReleaseAt: availability?.scheduledReleaseAt ?? null,
      estimatedDeliveryAt: availability?.estimatedDeliveryAt ?? null,
      vendorId: vendor.id,
      isRestricted: restrictedCategoryIds.has(product.vendor_business_category_id ?? ""),
      vendorSlug: vendor.slug,
      vendorName: vendor.business_name,
      menuProductId: product.id,
    }];
  });

  const from = page * pageSize;
  const allProducts = [...products, ...electronicsListings];
  const pagedProducts = allProducts.slice(from, from + pageSize);
  return NextResponse.json({
    products: pagedProducts,
    page,
    pageSize,
    hasMore: from + pageSize < allProducts.length,
    departments: departments ?? [],
    categories: categories ?? [],
    subcategories,
  }, { headers: cacheHeaders });
}

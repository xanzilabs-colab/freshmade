import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { hasSupabaseEnv } from "@/lib/env";
import { catalogImageUrl } from "@/lib/catalog-images";

export const dynamic = "force-dynamic";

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
};

type ShopVendorRow = {
  id: string;
  slug: string;
  business_name: string;
  is_store_active: boolean;
  orders_paused: boolean;
};

async function fetchAllCatalogueProducts(admin: ReturnType<typeof supabaseAdmin>): Promise<CatalogueProduct[]> {
  const pageSize = 1000;
  const rows: CatalogueProduct[] = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await admin.from("shop_catalogue_products")
      .select("id,name,brand,size_label,barcode,price_cents,image_path,department_id,category_id,is_active")
      .eq("is_active", true)
      .order("name")
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as CatalogueProduct[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function GET() {
  if (!hasSupabaseEnv()) return NextResponse.json({ products: [], departments: [], categories: [] });

  const admin = supabaseAdmin();
  const [{ data: partners, error: partnersError }, { data: listings, error: listingsError }, { data: departments, error: departmentsError }, { data: categories, error: categoriesError }, catalogue] = await Promise.all([
    admin.from("shop_run_partners").select("id,vendor_id,is_enabled").eq("is_enabled", true),
    admin.from("shop_catalogue_partner_products").select("partner_id,catalogue_product_id,price_cents,stock_qty,is_available").eq("is_available", true),
    admin.from("shop_catalogue_departments").select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    admin.from("shop_catalogue_categories").select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    fetchAllCatalogueProducts(admin),
  ]);
  if (partnersError || listingsError || departmentsError || categoriesError) {
    return NextResponse.json({ error: "Could not load shop catalogue." }, { status: 500 });
  }

  const vendorIds = [...new Set((partners ?? []).map((partner) => partner.vendor_id as string))];
  const vendorsWithLocation = await admin.from("vendors")
    .select("id,slug,business_name,is_store_active,orders_paused,zone_id,department")
    .in("id", vendorIds);
  let vendorRows: ShopVendorRow[] = (vendorsWithLocation.data ?? []) as ShopVendorRow[];
  if (vendorsWithLocation.error) {
    const vendorsFallback = await admin.from("vendors")
      .select("id,slug,business_name,is_store_active,orders_paused")
      .in("id", vendorIds);
    if (vendorsFallback.error) return NextResponse.json({ error: "Could not load shop partners." }, { status: 500 });
    vendorRows = (vendorsFallback.data ?? []) as ShopVendorRow[];
  }

  const eligibleVendorIds = new Set(vendorRows
    .filter((vendor) => vendor.is_store_active && !vendor.orders_paused)
    .map((vendor) => vendor.id));
  const vendorsById = new Map(vendorRows.map((vendor) => [vendor.id, vendor]));
  const partnersById = new Map((partners ?? []).map((partner) => [partner.id, partner]));

  const eligibleListings = (listings ?? []).filter((listing) => {
    const partner = partnersById.get(listing.partner_id);
    return Boolean(partner && eligibleVendorIds.has(partner.vendor_id) && (listing.stock_qty ?? 0) > 2);
  });
  const catalogueIds = [...new Set(eligibleListings.map((listing) => listing.catalogue_product_id as string))];
  const menuResult = catalogueIds.length
    ? await admin.from("products")
      .select("id,vendor_id,catalogue_product_id,name,price_cents,image_path")
      .in("catalogue_product_id", catalogueIds)
      .is("deleted_at", null)
    : { data: [], error: null };
  if (menuResult.error) return NextResponse.json({ error: "Could not load shop menu products." }, { status: 500 });

  const catalogueById = new Map((catalogue ?? []).map((product) => [product.id, product]));
  const departmentsById = new Map((departments ?? []).map((department) => [department.id, department]));
  const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));
  const menuByCatalogueAndVendor = new Map(
    (menuResult.data ?? []).map((product) => [`${product.vendor_id}:${product.catalogue_product_id}`, product]),
  );
  const aggregated = new Map<string, {
    product: CatalogueProduct;
    combinedStock: number;
    partnerCount: number;
    partnerIds: Set<string>;
  }>();

  for (const listing of eligibleListings) {
    const product = catalogueById.get(listing.catalogue_product_id) as CatalogueProduct | undefined;
    const partner = partnersById.get(listing.partner_id);
    if (!product || !partner) continue;
    const vendor = vendorsById.get(partner.vendor_id);
    if (!vendor) continue;
    const identity = product.barcode
      ? `barcode:${product.barcode.trim()}`
      : `name:${(product.brand ?? "").trim().toLowerCase()}:${product.name.trim().toLowerCase()}:${(product.size_label ?? "").trim().toLowerCase()}`;
    const current = aggregated.get(identity);
    const partnerIds = current?.partnerIds ?? new Set<string>();
    partnerIds.add(partner.vendor_id);
    aggregated.set(identity, {
      product,
      combinedStock: (current?.combinedStock ?? 0) + (listing.stock_qty ?? 0),
      partnerCount: partnerIds.size,
      partnerIds,
    });
  }

  const products = [...aggregated.entries()].flatMap(([, aggregate]) => {
    const product = aggregate.product;
    const listing = eligibleListings.find((item) => item.catalogue_product_id === product.id);
    const partner = listing ? partnersById.get(listing.partner_id) : undefined;
    const vendor = partner ? vendorsById.get(partner.vendor_id) : undefined;
    if (!vendor || !partner) return [];
    const menuProduct = menuByCatalogueAndVendor.get(`${vendor.id}:${product.id}`);
    if (!menuProduct) return [];
    const department = departmentsById.get(product.department_id ?? "");
    const category = categoriesById.get(product.category_id ?? "");
    const imagePath = product.image_path;
    return [{
      id: product.id,
      name: product.name,
      brand: product.brand,
      sizeLabel: product.size_label,
      barcode: product.barcode,
      priceCents: product.price_cents,
      image: catalogImageUrl(imagePath, (path) => admin.storage.from("shop-catalogue").getPublicUrl(path).data.publicUrl),
      departmentId: product.department_id,
      departmentName: department?.name ?? null,
      categoryId: product.category_id,
      categoryName: category?.name ?? null,
      combinedStock: aggregate.combinedStock,
      partnerCount: aggregate.partnerCount,
      vendorId: vendor.id,
      vendorSlug: vendor.slug,
      vendorName: vendor.business_name,
      menuProductId: menuProduct.id,
    }];
  });

  return NextResponse.json({
    products,
    departments: departments ?? [],
    categories: categories ?? [],
  });
}

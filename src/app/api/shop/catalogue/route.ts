import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { catalogImageUrl } from "@/lib/catalog-images";
import { aggregateShopCatalogueStock, type ShopCatalogueStockEntry } from "@/lib/shop-catalogue-stock";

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
  department?: string | null;
};

type VendorCatalogueProduct = {
  id: string;
  vendor_id: string;
  catalogue_product_id: string;
  stock_count: number;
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

async function fetchAvailableVendorCatalogueProducts(
  admin: ReturnType<typeof supabaseAdmin>,
): Promise<VendorCatalogueProduct[]> {
  const pageSize = 1000;
  const rows: VendorCatalogueProduct[] = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await admin.from("products")
      .select("id,vendor_id,catalogue_product_id,stock_count")
      .not("catalogue_product_id", "is", null)
      .eq("is_available", true)
      .eq("track_stock", true)
      .gt("stock_count", 2)
      .is("deleted_at", null)
      .order("id")
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as VendorCatalogueProduct[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export async function GET() {
  if (!hasSupabaseEnv()) return NextResponse.json({ products: [], departments: [], categories: [] });

  const admin = supabaseAdmin();
  const [{ data: departments, error: departmentsError }, { data: categories, error: categoriesError }, catalogue] = await Promise.all([
    admin.from("shop_catalogue_departments").select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    admin.from("shop_catalogue_categories").select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name"),
    fetchAllCatalogueProducts(admin),
  ]);
  if (departmentsError || categoriesError) {
    console.error("Could not load Shop catalogue departments or categories.", { departmentsError, categoriesError });
    return NextResponse.json({ error: "Could not load shop catalogue." }, { status: 500 });
  }

  let menuProducts: VendorCatalogueProduct[];
  try {
    menuProducts = await fetchAvailableVendorCatalogueProducts(admin);
  } catch (error) {
    console.error("Could not load Shop vendor catalogue stock.", error);
    return NextResponse.json({ error: "Could not load shop products." }, { status: 500 });
  }
  const catalogueById = new Map((catalogue ?? []).map((product) => [product.id, product]));
  const vendorIds = [...new Set(menuProducts.map((product) => product.vendor_id))];
  if (!vendorIds.length) {
    return NextResponse.json({ products: [], departments: departments ?? [], categories: categories ?? [] });
  }
  const demoEnabled = demoVendorsEnabled();
  let vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,is_store_active,orders_paused,department")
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
  const statusResults = await Promise.all(vendorRows.map((vendor) =>
    admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
  ));
  if (statusResults.some((status) => status.error)) {
    console.error("Could not load Shop vendor availability.", statusResults.filter((status) => status.error));
    return NextResponse.json({ error: "Could not load shop availability." }, { status: 500 });
  }
  const vendorsById = new Map(vendorRows
    .filter((vendor, index) => (
      statusResults[index].data === true
      && vendor.department !== "food"
    ))
    .map((vendor) => [vendor.id, vendor]));
  const departmentsById = new Map((departments ?? []).map((department) => [department.id, department]));
  const categoriesById = new Map((categories ?? []).map((category) => [category.id, category]));
  const stockEntries: ShopCatalogueStockEntry[] = menuProducts.flatMap((menuProduct) => {
    const catalogueProduct = catalogueById.get(menuProduct.catalogue_product_id);
    const vendor = vendorsById.get(menuProduct.vendor_id);
    if (!catalogueProduct || !vendor) return [];
    return [{
      product: catalogueProduct,
      vendorId: vendor.id,
      menuProductId: menuProduct.id,
      stockCount: menuProduct.stock_count,
    }];
  });
  const products = aggregateShopCatalogueStock(stockEntries).flatMap((aggregate) => {
    const product = aggregate.product;
    const vendor = vendorsById.get(aggregate.vendorId);
    if (!vendor) return [];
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
      image: catalogImageUrl(imagePath, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl),
      departmentId: product.department_id,
      departmentName: department?.name ?? null,
      categoryId: product.category_id,
      categoryName: category?.name ?? null,
      combinedStock: aggregate.combinedStock,
      partnerCount: aggregate.partnerCount,
      vendorId: vendor.id,
      vendorSlug: vendor.slug,
      vendorName: vendor.business_name,
      menuProductId: aggregate.menuProductId,
    }];
  });

  return NextResponse.json({
    products,
    departments: departments ?? [],
    categories: categories ?? [],
  });
}

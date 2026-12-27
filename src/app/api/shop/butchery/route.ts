import { NextResponse } from "next/server";
import { catalogImageUrl } from "@/lib/catalog-images";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { estimateShopSchedule, type ShopQueueOrder, type ShopVendorHours } from "@/lib/shop-scheduling";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { fetchAllPages } from "@/lib/supabase/paginate";

export const dynamic = "force-dynamic";
const cacheHeaders = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

export async function GET() {
  if (!hasSupabaseEnv()) return NextResponse.json({ products: [] });
  try {
    const admin = supabaseAdmin({ signal: AbortSignal.timeout(15_000) });
    const { data: category, error: categoryError } = await admin.from("categories")
      .select("id")
      .in("slug", ["butcheries", "butchery"])
      .is("parent_id", null)
      .eq("is_active", true)
      .order("slug")
      .limit(1)
      .maybeSingle();
    if (categoryError) throw categoryError;
    if (!category) return NextResponse.json({ products: [] }, { headers: cacheHeaders });

    let vendorQuery = admin.from("vendors")
      .select("id,slug,business_name,is_store_active,orders_paused,default_prep_minutes")
      .eq("category_id", category.id)
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true)
      .eq("orders_paused", false);
    if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
    const { data: vendors, error: vendorError } = await vendorQuery;
    if (vendorError) throw vendorError;
    if (!vendors?.length) return NextResponse.json({ products: [] }, { headers: cacheHeaders });

    const vendorIds = vendors.map((vendor) => vendor.id);
    const [productResult, departmentResult, categoryResult, subcategoryResult, hoursResult, queueResult] = await Promise.all([
      fetchAllPages((from, to) => admin.from("products")
        .select("id,vendor_id,name,description,menu_category,price_cents,stock_count,department_id,category_id,subcategory_id,attributes,product_images(path,sort_order)")
        .in("vendor_id", vendorIds).eq("is_available", true).eq("track_stock", true)
        .gt("stock_count", 0).is("catalogue_product_id", null).is("deleted_at", null)
        .order("name").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
        .select("id,name,sort_order").eq("is_active", true).order("sort_order").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
        .select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
        .select("id,category_id,name,sort_order").eq("is_active", true).order("sort_order").range(from, to)),
      admin.from("vendor_hours").select("vendor_id,dow,open_time,close_time").in("vendor_id", vendorIds),
      admin.from("orders").select("vendor_id,status,prep_minutes,ready_eta,awaiting_since,created_at,scheduled_release_at")
        .in("vendor_id", vendorIds).in("status", ["confirmed", "awaiting_vendor", "preparing", "scheduled"]),
    ]);
    if (productResult.error) throw productResult.error;
    if (departmentResult.error) throw departmentResult.error;
    if (categoryResult.error) throw categoryResult.error;
    if (subcategoryResult.error) throw subcategoryResult.error;

    const departmentsById = new Map(departmentResult.data.map((item) => [item.id, item]));
    const categoriesById = new Map(categoryResult.data.map((item) => [item.id, item]));
    const subcategoriesById = new Map(subcategoryResult.data.map((item) => [item.id, item]));
    const butcheryDepartment = departmentResult.data.find((item) => item.name === "Butchery");
    if (!butcheryDepartment) return NextResponse.json({ products: [] }, { headers: cacheHeaders });
    const butcheryCategoryIds = new Set(categoryResult.data
      .filter((item) => item.department_id === butcheryDepartment.id).map((item) => item.id));

    const vendorStatus = await Promise.all(vendors.map(async (vendor) => {
      const [openResult, businessOpenResult] = await Promise.all([
        admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
        admin.rpc("vendor_business_open_now", { p_vendor: vendor.id }),
      ]);
      if (openResult.error || businessOpenResult.error) throw openResult.error ?? businessOpenResult.error;
      return [vendor.id, {
        openNow: openResult.data === true,
        businessOpenNow: businessOpenResult.data === true,
      }] as const;
    }));
    const statusByVendor = new Map(vendorStatus);
    const hoursByVendor = new Map<string, ShopVendorHours[]>();
    for (const row of hoursResult.data ?? []) {
      const hours = hoursByVendor.get(row.vendor_id) ?? [];
      hours.push({ dow: row.dow, open_time: row.open_time, close_time: row.close_time });
      hoursByVendor.set(row.vendor_id, hours);
    }
    const queueByVendor = new Map<string, ShopQueueOrder[]>();
    for (const row of queueResult.data ?? []) {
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
    const vendorsById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    const products = productResult.data.flatMap((product) => {
      const department = departmentsById.get(product.department_id ?? "");
      const categoryRow = categoriesById.get(product.category_id ?? "");
      const vendor = vendorsById.get(product.vendor_id);
      if (!vendor || !department || department.id !== butcheryDepartment.id
        || !categoryRow || !butcheryCategoryIds.has(categoryRow.id)) return [];
      const status = statusByVendor.get(vendor.id);
      const schedule = estimateShopSchedule(
        new Date(),
        hoursByVendor.get(vendor.id) ?? [],
        queueByVendor.get(vendor.id) ?? [],
        vendor.default_prep_minutes ?? 20,
      );
      const imagePath = product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null;
      const attributes = product.attributes && typeof product.attributes === "object" && !Array.isArray(product.attributes)
        ? product.attributes as Record<string, string>
        : {};
      return [{
        id: product.id,
        name: product.name,
        brand: null,
        sizeLabel: attributes.selling_unit === "kg" ? "Per kg" : "Per pack",
        priceCents: product.price_cents,
        image: catalogImageUrl(imagePath, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
        departmentId: department.id,
        departmentName: department.name,
        categoryId: categoryRow.id,
        categoryName: categoryRow.name,
        subcategoryId: product.subcategory_id,
        subcategoryName: subcategoriesById.get(product.subcategory_id ?? "")?.name ?? null,
        attributes,
        combinedStock: product.stock_count ?? 0,
        orderCount: 0,
        partnerCount: 1,
        selectedVendorStock: product.stock_count ?? 0,
        availableNow: status?.openNow ?? false,
        businessOpenNow: status?.businessOpenNow ?? false,
        scheduledReleaseAt: schedule?.releaseAt.toISOString() ?? null,
        estimatedDeliveryAt: schedule?.deliveryAt.toISOString() ?? null,
        vendorId: vendor.id,
        vendorSlug: vendor.slug,
        menuProductId: product.id,
        isButchery: true,
        isAlcoholic: false,
      }];
    });
    return NextResponse.json({ products }, { headers: cacheHeaders });
  } catch (error) {
    console.error("Could not load Butchery listings.", error);
    return NextResponse.json({ error: "Could not load Butchery products." }, { status: 500 });
  }
}

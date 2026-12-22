import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { isMissingShopCatalogueProductSubcategoryColumn } from "@/lib/shop-catalogue-schema";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManageManualMenu, rankCatalogueDepartments } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { fetchAllPages, isPostgrestCode } from "@/lib/supabase/paginate";

const AddCatalogueProduct = z.object({
  catalogueProductId: z.string().uuid(),
  stockCount: z.number().int().min(0).max(10000),
});

export async function GET(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const url = new URL(request.url);
    const page = Math.max(0, Number.parseInt(url.searchParams.get("page") ?? "0", 10) || 0);
    const pageSize = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get("pageSize") ?? "24", 10) || 24));
    const departmentId = url.searchParams.get("departmentId") ?? "";
    const categoryId = url.searchParams.get("categoryId") ?? "";
    const subcategoryId = url.searchParams.get("subcategoryId") ?? "";
    const search = url.searchParams.get("search")?.trim() ?? "";
    const [departmentResult, categoryResult, subcategoryResult, addedResult, categorySlugs] = await Promise.all([
      fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
        .select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
        .select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
        .select("id,category_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      admin.from("products").select("catalogue_product_id").eq("vendor_id", vendor.id).is("deleted_at", null).not("catalogue_product_id", "is", null),
      vendorCategorySlugs(admin, vendor.id, vendor.category_id),
    ]);
    if (departmentResult.error) throw departmentResult.error;
    if (categoryResult.error) throw categoryResult.error;
    if (subcategoryResult.error && !isPostgrestCode(subcategoryResult.error, "PGRST205")) throw subcategoryResult.error;
    let productQuery = admin.from("shop_catalogue_products")
      .select("id,name,description,brand,size_label,barcode,external_id,price_cents,image_path,department_id,category_id,subcategory_id", { count: "exact" })
      .eq("is_active", true);
    if (departmentId) productQuery = productQuery.eq("department_id", departmentId);
    if (categoryId) productQuery = productQuery.eq("category_id", categoryId);
    if (subcategoryId) productQuery = productQuery.eq("subcategory_id", subcategoryId);
    if (search) {
      const term = search.replace(/[%,()]/g, "\\$&");
      productQuery = productQuery.or(`name.ilike.%${term}%,brand.ilike.%${term}%,size_label.ilike.%${term}%,barcode.ilike.%${term}%`);
    }
    const productResult = await productQuery.order("name").order("id").range(page * pageSize, (page + 1) * pageSize - 1);
    let catalogueProducts = productResult.data ?? [];
    let totalProducts = productResult.count ?? 0;
    if (isMissingShopCatalogueProductSubcategoryColumn(productResult.error)) {
      console.warn("shop_catalogue_products.subcategory_id is not installed; loading vendor catalogue without subcategory assignments.");
      let legacyQuery = admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,price_cents,image_path,department_id,category_id", { count: "exact" })
        .eq("is_active", true);
      if (departmentId) legacyQuery = legacyQuery.eq("department_id", departmentId);
      if (categoryId) legacyQuery = legacyQuery.eq("category_id", categoryId);
      if (search) {
        const term = search.replace(/[%,()]/g, "\\$&");
        legacyQuery = legacyQuery.or(`name.ilike.%${term}%,brand.ilike.%${term}%,size_label.ilike.%${term}%,barcode.ilike.%${term}%`);
      }
      const legacyProductResult = await legacyQuery.order("name").order("id").range(page * pageSize, (page + 1) * pageSize - 1);
      if (legacyProductResult.error) throw legacyProductResult.error;
      catalogueProducts = legacyProductResult.data.map((product) => ({ ...product, subcategory_id: null }));
      totalProducts = legacyProductResult.count ?? 0;
    } else if (productResult.error) {
      throw productResult.error;
    }
    if (addedResult.error) throw addedResult.error;

    const departments = rankCatalogueDepartments(departmentResult.data, categorySlugs);
    const activeDepartmentIds = new Set(departments.map((department) => department.id));
    const otherDepartmentId = departments.find((department) => department.name.toLocaleLowerCase() === "other")?.id ?? null;
    const departmentCounts = Object.fromEntries(await Promise.all(departments.map(async (department) => {
      const { count, error } = await admin.from("shop_catalogue_products")
        .select("id", { count: "exact", head: true })
        .eq("department_id", department.id).eq("is_active", true);
      if (error) throw error;
      return [department.id, count ?? 0] as const;
    })));
    return Response.json({
      departments,
      categories: categoryResult.data,
      subcategories: isPostgrestCode(subcategoryResult.error, "PGRST205") ? [] : subcategoryResult.data,
      departmentCounts,
      products: catalogueProducts.map((product) => ({
        ...product,
        department_id: product.department_id && activeDepartmentIds.has(product.department_id)
          ? product.department_id
          : otherDepartmentId,
        image_url: catalogImageUrl(product.image_path, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl),
      })),
      page,
      pageSize,
      totalProducts,
      hasMore: (page + 1) * pageSize < totalProducts,
      addedCatalogueProductIds: (addedResult.data ?? []).flatMap((product) => product.catalogue_product_id ? [product.catalogue_product_id] : []),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = AddCatalogueProduct.parse(await request.json());
    const admin = supabaseAdmin();
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    if (canManageManualMenu(categorySlugs)) {
      throw new HttpError(403, "Your shop uses a manual menu. Catalogue products are not enabled for this category.");
    }
    const { data: catalogueProduct, error: catalogueError } = await admin.from("shop_catalogue_products")
      .select("id,name,price_cents,is_active").eq("id", input.catalogueProductId).maybeSingle();
    if (catalogueError) throw catalogueError;
    if (!catalogueProduct?.is_active) throw new HttpError(404, "This catalogue item is no longer available.");
    if (catalogueProduct.name.trim().length < 2 || catalogueProduct.name.trim().length > 80) {
      throw new HttpError(400, "This catalogue item needs a shorter name before it can be added. Contact support.");
    }
    if (!catalogueProduct.price_cents || catalogueProduct.price_cents < 1) {
      throw new HttpError(400, "This catalogue item needs a price before it can be added.");
    }

    const { data: productId, error } = await admin.rpc("add_vendor_catalogue_menu_item", {
      p_vendor_id: vendor.id,
      p_catalogue_product_id: catalogueProduct.id,
      p_stock_count: input.stockCount,
    });
    if (error?.message.includes("catalogue_item_already_added")) {
      throw new HttpError(409, "This catalogue item is already on your menu.");
    }
    if (error?.message.includes("catalogue_product_unavailable")) {
      throw new HttpError(404, "This catalogue item is no longer available.");
    }
    if (error?.message.includes("catalogue_product_missing_price")) {
      throw new HttpError(400, "This catalogue item needs a price before it can be added.");
    }
    if (error?.message.includes("catalogue_product_name_out_of_range")) {
      throw new HttpError(400, "This catalogue item needs a shorter name before it can be added. Contact support.");
    }
    if (error?.message.includes("invalid_catalogue_stock_count")) {
      throw new HttpError(400, "Enter a stock count between 0 and 10,000.");
    }
    if (error?.message.includes("catalogue_stock_vendor_required")) {
      throw new HttpError(403, "Catalogue products are not enabled for this shop category.");
    }
    if (error) throw error;
    if (!productId) throw new HttpError(500, "The catalogue item could not be added.");
    return Response.json({ productId }, { status: 201 });
  } catch (error) {
    return toResponse(error);
  }
}

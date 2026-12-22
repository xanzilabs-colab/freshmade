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

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [departmentResult, categoryResult, subcategoryResult, productResult, addedResult, categorySlugs] = await Promise.all([
      fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
        .select("id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
        .select("id,department_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
        .select("id,category_id,name,sort_order").eq("is_active", true).order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,price_cents,image_path,department_id,category_id,subcategory_id")
        .eq("is_active", true).order("name").order("id").range(from, to), { maxRows: 5_000 }),
      admin.from("products").select("catalogue_product_id").eq("vendor_id", vendor.id).is("deleted_at", null).not("catalogue_product_id", "is", null),
      vendorCategorySlugs(admin, vendor.id, vendor.category_id),
    ]);
    if (departmentResult.error) throw departmentResult.error;
    if (categoryResult.error) throw categoryResult.error;
    if (subcategoryResult.error && !isPostgrestCode(subcategoryResult.error, "PGRST205")) throw subcategoryResult.error;
    let catalogueProducts = productResult.data;
    if (isMissingShopCatalogueProductSubcategoryColumn(productResult.error)) {
      console.warn("shop_catalogue_products.subcategory_id is not installed; loading vendor catalogue without subcategory assignments.");
      const legacyProductResult = await fetchAllPages((from, to) => admin.from("shop_catalogue_products")
        .select("id,name,description,brand,size_label,barcode,external_id,price_cents,image_path,department_id,category_id")
        .eq("is_active", true).order("name").order("id").range(from, to), { maxRows: 5_000 });
      if (legacyProductResult.error) throw legacyProductResult.error;
      catalogueProducts = legacyProductResult.data.map((product) => ({ ...product, subcategory_id: null }));
    } else if (productResult.error) {
      throw productResult.error;
    }
    if (addedResult.error) throw addedResult.error;

    const departments = rankCatalogueDepartments(departmentResult.data, categorySlugs);
    const activeDepartmentIds = new Set(departments.map((department) => department.id));
    const otherDepartmentId = departments.find((department) => department.name.toLocaleLowerCase() === "other")?.id ?? null;
    return Response.json({
      departments,
      categories: categoryResult.data,
      subcategories: isPostgrestCode(subcategoryResult.error, "PGRST205") ? [] : subcategoryResult.data,
      products: catalogueProducts.map((product) => ({
        ...product,
        department_id: product.department_id && activeDepartmentIds.has(product.department_id)
          ? product.department_id
          : otherDepartmentId,
        image_url: catalogImageUrl(product.image_path, (path) => admin.storage.from("shop-catalogue-images").getPublicUrl(path).data.publicUrl),
      })),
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

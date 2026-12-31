import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { optionGroupsForRpc } from "@/lib/vendor-menu-options";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { canLookupProductBarcodes, canManageLivestockMenu, canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { localMarketProductCategories } from "@/lib/local-markets-server";
import { localMarketOrderName } from "@/lib/local-markets";
import { livestockColorError, livestockListingName, LivestockMenuSchema } from "@/lib/livestock-listings";
import { isMissingLivestockProductColumns, livestockListingSchemaInstalled, livestockProductCategories } from "@/lib/livestock-server";
import { ButcheryMenuSchema, ElectronicsMenuSchema, LocalMarketMenuSchema, VendorMenuCreateSchema } from "@/lib/vendor-menu-schema";
import { resolveButcheryProductClassification, saveButcheryProductClassification } from "@/lib/butchery-menu";
import { fetchAllPages, isPostgrestCode } from "@/lib/supabase/paginate";
import { BUTCHERY_VENDOR_DEPARTMENT_ACCESS } from "@/lib/shop/taxonomy";
import { ELECTRONICS_ACCESSORY_GROUPS } from "@/lib/electronics-taxonomy";
import { saveElectronicsMenuItem } from "@/lib/electronics-menu-server";
import {
  isMissingShopCatalogueProductSubcategoryColumn,
  isMissingVendorMenuProductClassificationColumn,
  isMissingVendorMenuProductSubcategoryColumn,
} from "@/lib/shop-catalogue-schema";

const Update = z.object({
  productId: z.string().uuid(),
  menu_category: z.string().trim().min(1).max(40).optional(),
  subcategory_id: z.string().uuid().nullable().optional(),
  is_available: z.boolean().optional(),
  track_stock: z.boolean().optional(),
  stock_count: z.number().int().min(0).max(10000).nullable().optional(),
  ready_now: z.boolean().optional(),
  prep_minutes: z.number().int().min(1).max(240).nullable().optional(),
  available_for_delivery: z.boolean().optional(),
  available_for_collection: z.boolean().optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [menuResult, departmentResult, categoryResult, subcategoryResult, categorySlugs] = await Promise.all([
      admin.from("products").select("*,product_images(path,sort_order)").eq("vendor_id", vendor.id).is("deleted_at", null).is("local_market_listing_id", null).is("local_market_category_id", null).order("sort_order"),
      fetchAllPages((from, to) => admin.from("shop_catalogue_departments")
        .select("id,name,sort_order").order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_categories")
        .select("id,department_id,slug,name,sort_order").order("sort_order").order("name").order("id").range(from, to)),
      fetchAllPages((from, to) => admin.from("shop_catalogue_subcategories")
        .select("id,category_id,name,sort_order").order("sort_order").order("name").order("id").range(from, to)),
      vendorCategorySlugs(admin, vendor.id, vendor.category_id),
    ]);
    let { data, error } = menuResult;
    if (isMissingLivestockProductColumns(error)
      || isMissingVendorMenuProductClassificationColumn(error)
      || isMissingVendorMenuProductSubcategoryColumn(error)) {
      console.warn("Livestock listing columns are not installed; loading the existing menu fields.");
      const legacyMenuResult = await admin.from("products")
        .select("*,product_images(path,sort_order)")
        .eq("vendor_id", vendor.id).is("deleted_at", null).is("local_market_listing_id", null)
        .is("local_market_category_id", null).order("sort_order");
      if (legacyMenuResult.error) throw legacyMenuResult.error;
      data = (legacyMenuResult.data ?? []).map((product) => ({
        ...product,
        livestock_category_id: product.livestock_category_id ?? null,
        livestock_color: product.livestock_color ?? null,
      }));
      error = null;
    } else if (isMissingVendorMenuProductSubcategoryColumn(error)) {
      console.warn("products.subcategory_id is not installed; loading vendor menu without subcategory assignments.");
      const legacyMenuResult = await admin.from("products")
        .select("*,product_images(path,sort_order)")
        .eq("vendor_id", vendor.id).is("deleted_at", null).is("local_market_listing_id", null)
        .is("local_market_category_id", null).order("sort_order");
      if (legacyMenuResult.error) throw legacyMenuResult.error;
      data = (legacyMenuResult.data ?? []).map((product) => ({
        ...product,
        subcategory_id: null,
        livestock_category_id: product.livestock_category_id ?? null,
        livestock_color: product.livestock_color ?? null,
      }));
      error = null;
    }
    if (error) throw error;
    if (departmentResult.error) throw departmentResult.error;
    if (categoryResult.error) throw categoryResult.error;
    if (subcategoryResult.error && !isPostgrestCode(subcategoryResult.error, "PGRST205")) throw subcategoryResult.error;
    const catalogueProductIds = [...new Set((data ?? []).flatMap((product) => (
      product.catalogue_product_id ? [product.catalogue_product_id] : []
    )))];
    let catalogueProducts: {
      id: string;
      name: string;
      description: string | null;
      price_cents: number;
      department_id: string | null;
      category_id: string | null;
      subcategory_id: string | null;
    }[] = [];
    if (catalogueProductIds.length) {
      const catalogueResult = await admin.from("shop_catalogue_products")
        .select("id,name,description,price_cents,department_id,category_id,subcategory_id")
        .in("id", catalogueProductIds);
      if (isMissingShopCatalogueProductSubcategoryColumn(catalogueResult.error)) {
        const legacyCatalogueResult = await admin.from("shop_catalogue_products")
          .select("id,name,description,price_cents,department_id,category_id")
          .in("id", catalogueProductIds);
        if (legacyCatalogueResult.error) throw legacyCatalogueResult.error;
        catalogueProducts = (legacyCatalogueResult.data ?? []).map((product) => ({
          ...product,
          subcategory_id: null,
        }));
      } else {
        if (catalogueResult.error) throw catalogueResult.error;
        catalogueProducts = catalogueResult.data ?? [];
      }
    }
    const catalogueProductsById = new Map(catalogueProducts.map((product) => [product.id, product]));
    const departmentsById = new Map((departmentResult.data ?? []).map((department) => [department.id, department]));
    const categoriesById = new Map((categoryResult.data ?? []).map((category) => [category.id, category]));
    const localMarketMode = categorySlugs.includes("local-markets") || vendor.department === "gardens_local_market";
    const localMarketCategories = localMarketMode ? await localMarketProductCategories(admin) : [];
    const livestockMode = !localMarketMode && canManageLivestockMenu(categorySlugs);
    const butcheryMode = !localMarketMode && !livestockMode
      && (categorySlugs.includes("butcheries") || categorySlugs.includes("butchery"));
    const electronicsMode = !localMarketMode && !livestockMode && !butcheryMode
      && categorySlugs.includes("electronics-accessories");
    const livestockCategories = livestockMode ? await livestockProductCategories(admin) : [];
    const livestockListingsReady = livestockMode ? await livestockListingSchemaInstalled(admin) : true;
    const products = (data ?? []).map((product) => {
      const catalogueProduct = product.catalogue_product_id
        ? catalogueProductsById.get(product.catalogue_product_id)
        : null;
      const category = catalogueProduct?.category_id
        ? categoriesById.get(catalogueProduct.category_id)
        : null;
      const department = catalogueProduct?.department_id
        ? departmentsById.get(catalogueProduct.department_id)
        : null;
      const productImages: { id: string; path: string; sort_order: number }[] = product.product_images ?? [];
      return {
        ...product,
        ...(product.catalogue_product_id ? {
          name: catalogueProduct?.name ?? product.name,
          description: catalogueProduct?.description ?? null,
          price_cents: catalogueProduct?.price_cents ?? product.price_cents,
          menu_category: category?.name ?? department?.name ?? "Other",
          subcategory_id: catalogueProduct?.subcategory_id ?? null,
        } : {}),
        product_images: productImages.map((image) => ({
          ...image,
          url: catalogImageUrl(image.path, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
        })).sort((a, b) => a.sort_order - b.sort_order),
      };
    });
    return Response.json({
      products,
      departments: departmentResult.data,
      categories: categoryResult.data,
      subcategories: isPostgrestCode(subcategoryResult.error, "PGRST205") ? [] : subcategoryResult.data,
      menuCategories: groupByMenuCategory(products).map((group) => group.category),
      defaultPrepMinutes: vendor.default_prep_minutes,
      canManageManualMenu: canManageManualMenu(categorySlugs),
      barcodeLookupAvailable: canLookupProductBarcodes(categorySlugs),
      localMarketMode,
      localMarketCategories,
      livestockMode,
      livestockCategories,
      livestockListingsReady,
      butcheryMode,
      electronicsMode,
      allowedElectronicsGroupSlugs: electronicsMode
        ? ELECTRONICS_ACCESSORY_GROUPS.filter((group) => categorySlugs.includes(group.slug)).map((group) => group.slug)
        : [],
      butcheryDepartments: butcheryMode
        ? (departmentResult.data ?? []).filter((department) => department.name === "Butchery")
        : [],
      allowedButcheryDepartmentNames: butcheryMode
        ? [...new Set(categorySlugs.flatMap((slug) => BUTCHERY_VENDOR_DEPARTMENT_ACCESS[slug] ?? []))]
        : [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    const localMarketMode = categorySlugs.includes("local-markets") || vendor.department === "gardens_local_market";
    const butcheryMode = !localMarketMode && !canManageLivestockMenu(categorySlugs)
      && (categorySlugs.includes("butcheries") || categorySlugs.includes("butchery"));
    const electronicsMode = !localMarketMode && !canManageLivestockMenu(categorySlugs)
      && !butcheryMode && categorySlugs.includes("electronics-accessories");
    if (localMarketMode) {
      const body = await request.json();
      const input = LocalMarketMenuSchema.parse(body);
      const category = (await localMarketProductCategories(admin))
        .find((item) => item.id === input.localMarketCategoryId);
      if (!category) throw new HttpError(400, "Choose an active Local Markets item.");
      const productName = localMarketOrderName(category.name, {
        market_bundle_type: input.bundleType,
        market_bundle_value: input.bundleValue,
        market_bundle_unit: input.bundleUnit,
      });
      const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
        p_product_id: null,
        p_vendor_id: vendor.id,
        p_product: {
          name: productName,
          description: "",
          menu_category: "Local Markets",
          price_cents: input.priceCents,
          is_available: input.isAvailable,
          ready_now: true,
          prep_minutes: null,
          available_for_delivery: input.availableForDelivery,
          available_for_collection: input.availableForCollection,
          track_stock: false,
          stock_count: null,
          local_market_category_id: input.localMarketCategoryId,
          market_bundle_type: input.bundleType,
          market_bundle_value: input.bundleValue,
          market_bundle_unit: input.bundleUnit,
        },
        p_groups: optionGroupsForRpc([]),
      });
      if (error) throw error;
      if (!productId) throw new HttpError(500, "The Local Markets item could not be saved.");
      return Response.json({ productId }, { status: 201 });
    }
    if (butcheryMode) {
      const input = ButcheryMenuSchema.parse(await request.json());
      const classification = await resolveButcheryProductClassification(admin, categorySlugs, input);
      const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
        p_product_id: null,
        p_vendor_id: vendor.id,
        p_product: {
          name: input.name,
          description: input.description,
          menu_category: classification.category.name,
          subcategory_id: input.subcategoryId,
          price_cents: input.priceCents,
          is_available: input.isAvailable,
          ready_now: true,
          prep_minutes: null,
          available_for_delivery: input.availableForDelivery,
          available_for_collection: input.availableForCollection,
          track_stock: true,
          stock_count: input.stockCount,
          low_stock_threshold: input.lowStockThreshold,
          barcode: input.barcode,
        },
        p_groups: optionGroupsForRpc(input.optionGroups),
      });
      if (error) throw error;
      if (!productId) throw new HttpError(500, "The Butchery item could not be saved.");
      await saveButcheryProductClassification(
        admin, vendor.id, productId, classification, input.subcategoryId, input.sellingUnit, input.barcodeSource,
      );
      return Response.json({ productId }, { status: 201 });
    }
    if (electronicsMode) {
      const input = ElectronicsMenuSchema.parse(await request.json());
      const productId = await saveElectronicsMenuItem(admin, vendor.id, categorySlugs, input);
      return Response.json({ productId }, { status: 201 });
    }
    if (canManageLivestockMenu(categorySlugs)) {
      if (!await livestockListingSchemaInstalled(admin)) {
        throw new HttpError(503, "Live stock listings are not ready yet. Apply the livestock vendor listings migration first.");
      }
      const input = LivestockMenuSchema.parse(await request.json());
      const category = (await livestockProductCategories(admin))
        .find((item) => item.id === input.livestockCategoryId);
      if (!category) throw new HttpError(400, "Choose an active live stock category.");
      const colorError = livestockColorError(category.slug, input.livestockColor);
      if (colorError) throw new HttpError(400, colorError);
      const productName = livestockListingName(category.name, input.livestockColor, {
        type: input.bundleType,
        value: input.bundleValue,
        unit: input.bundleUnit,
      });
      const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
        p_product_id: null,
        p_vendor_id: vendor.id,
        p_product: {
          name: productName,
          description: "",
          menu_category: "Live Stock",
          price_cents: input.priceCents,
          is_available: input.isAvailable,
          ready_now: true,
          prep_minutes: null,
          available_for_delivery: input.availableForDelivery,
          available_for_collection: input.availableForCollection,
          track_stock: true,
          stock_count: 0,
          low_stock_threshold: 5,
          livestock_category_id: input.livestockCategoryId,
          livestock_color: input.livestockColor,
          market_bundle_type: input.bundleType,
          market_bundle_value: input.bundleValue,
          market_bundle_unit: input.bundleUnit,
        },
        p_groups: optionGroupsForRpc([]),
      });
      if (error) throw error;
      if (!productId) throw new HttpError(500, "The live stock listing could not be saved.");
      return Response.json({ productId }, { status: 201 });
    }
    if (!canManageManualMenu(categorySlugs)) {
      throw new HttpError(403, "Choose items from the shop catalogue to add products to your menu.");
    }
    const body = await request.json();
    const input = VendorMenuCreateSchema.parse(body);
    if (input.trackStock && input.stockCount === null) throw new HttpError(400, "Enter a stock count when stock tracking is on.");
    const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
      p_product_id: null,
      p_vendor_id: vendor.id,
      p_product: {
        name: input.name,
        description: input.description,
        menu_category: input.menuCategory,
        subcategory_id: input.subcategoryId,
        price_cents: input.priceCents,
        is_available: input.isAvailable,
        ready_now: input.readyNow,
        prep_minutes: input.prepMinutes,
        available_for_delivery: input.availableForDelivery,
        available_for_collection: input.availableForCollection,
        track_stock: input.trackStock,
        stock_count: input.trackStock ? input.stockCount : null,
        low_stock_threshold: input.trackStock ? input.lowStockThreshold : null,
        barcode: input.barcode,
        attributes: { barcodeSource: input.barcodeSource },
      },
      p_groups: optionGroupsForRpc(input.optionGroups),
    });
    if (error) throw error;
    if (!productId) throw new HttpError(500, "The menu item could not be saved.");
    return Response.json({ productId }, { status: 201 });
  } catch (error) { return toResponse(error); }
}
export async function PATCH(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Update.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.menu_category !== undefined || input.subcategory_id !== undefined
      || input.ready_now !== undefined || input.prep_minutes !== undefined || input.track_stock !== undefined) {
      const { data: product, error } = await admin.from("products")
        .select("catalogue_product_id")
        .eq("id", input.productId).eq("vendor_id", vendor.id)
        .is("deleted_at", null).maybeSingle();
      if (error) throw error;
      if (!product) throw new HttpError(404, "Menu item not found.");
      if (product.catalogue_product_id) {
        if (input.menu_category !== undefined || input.subcategory_id !== undefined) {
          throw new HttpError(409, "Catalogue classifications are managed in the main catalogue.");
        }
        if (input.ready_now !== undefined || input.prep_minutes !== undefined || input.track_stock !== undefined) {
          throw new HttpError(409, "Catalogue details and stock tracking are managed centrally. Update availability or stock only.");
        }
      }
    }
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    if (!canManageManualMenu(categorySlugs)
      && (input.track_stock !== undefined || input.stock_count !== undefined)) {
      throw new HttpError(409, "Update catalogue stock in the daily stock tracker.");
    }
    if (!canManageManualMenu(categorySlugs)
      && (input.ready_now === false || (input.prep_minutes !== undefined && input.prep_minutes !== null))) {
      throw new HttpError(409, "Catalogue products are always ready now and do not have preparation time.");
    }
    const patch: Record<string, unknown> = {};
    for (const key of ["menu_category", "subcategory_id", "is_available", "track_stock", "stock_count", "ready_now", "prep_minutes", "available_for_delivery", "available_for_collection"] as const) {
      if (input[key] !== undefined) patch[key] = input[key];
    }
    if (!canManageManualMenu(categorySlugs)) {
      patch.ready_now = true;
      patch.prep_minutes = null;
    }
    if (!Object.keys(patch).length) throw new HttpError(400, "No changes supplied.");
    const { data, error } = await admin.from("products").update(patch).eq("id", input.productId).eq("vendor_id", vendor.id).is("local_market_listing_id", null).is("local_market_category_id", null).select("id,subcategory_id,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection").single();
    if (error) throw error;
    return Response.json({ product: data });
  } catch (error) { return toResponse(error); }
}

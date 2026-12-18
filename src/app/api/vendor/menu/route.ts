import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { optionGroupsForRpc } from "@/lib/vendor-menu-options";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { LocalMarketMenuSchema, VendorMenuCreateSchema } from "@/lib/vendor-menu-schema";
import { localMarketOrderName } from "@/lib/local-markets";
import { localMarketProductCategories } from "@/lib/local-markets-server";

const Update = z.object({
  productId: z.string().uuid(),
  menu_category: z.string().trim().min(1).max(40).optional(),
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
    const [menuResult, categorySlugs] = await Promise.all([
      admin.from("products").select("id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,low_stock_threshold,ready_now,prep_minutes,catalogue_product_id,available_for_delivery,available_for_collection,local_market_category_id,market_bundle_type,market_bundle_value,market_bundle_unit,product_images(path,sort_order)").eq("vendor_id", vendor.id).is("deleted_at", null).order("sort_order"),
      vendorCategorySlugs(admin, vendor.id, vendor.category_id),
    ]);
    const { data, error } = menuResult;
    if (error) throw error;
    const localMarketMode = categorySlugs.includes("local-markets");
    const localMarketCategories = localMarketMode ? await localMarketProductCategories(admin) : [];
    const localMarketCategoriesById = new Map(localMarketCategories.map((category) => [category.id, category]));
    const products = (data ?? []).map((product) => ({
      ...product,
      local_market_category_name: product.local_market_category_id
        ? localMarketCategoriesById.get(product.local_market_category_id)?.name ?? null
        : null,
      local_market_parent_category_name: product.local_market_category_id
        ? localMarketCategoriesById.get(product.local_market_category_id)?.parentCategoryName ?? null
        : null,
      product_images: product.product_images.map((image) => ({
        ...image,
        url: catalogImageUrl(image.path, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
      })).sort((a, b) => a.sort_order - b.sort_order),
    }));
    return Response.json({
      products,
      menuCategories: groupByMenuCategory(products).map((group) => group.category),
      defaultPrepMinutes: vendor.default_prep_minutes,
      canManageManualMenu: canManageManualMenu(categorySlugs),
      localMarketMode,
      localMarketCategories,
    });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    if (!canManageManualMenu(categorySlugs)) {
      throw new HttpError(403, "Choose items from the shop catalogue to add products to your menu.");
    }
    const body = await request.json();
    if (categorySlugs.includes("local-markets")) {
      const input = LocalMarketMenuSchema.parse(body);
      const category = (await localMarketProductCategories(admin))
        .find((item) => item.id === input.localMarketCategoryId) ?? null;
      if (!category) throw new HttpError(400, "Choose an active Local Markets product category.");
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
          low_stock_threshold: null,
          local_market_category_id: input.localMarketCategoryId,
          market_bundle_type: input.bundleType,
          market_bundle_value: input.bundleValue,
          market_bundle_unit: input.bundleUnit,
        },
        p_groups: optionGroupsForRpc([]),
      });
      if (error) throw error;
      if (!productId) throw new HttpError(500, "The Local Markets listing could not be saved.");
      return Response.json({ productId }, { status: 201 });
    }

    const input = VendorMenuCreateSchema.parse(body);
    if (input.trackStock && input.stockCount === null) throw new HttpError(400, "Enter a stock count when stock tracking is on.");
    const { data: productId, error } = await admin.rpc("save_vendor_menu_item", {
      p_product_id: null,
      p_vendor_id: vendor.id,
      p_product: {
        name: input.name,
        description: input.description,
        menu_category: input.menuCategory,
        price_cents: input.priceCents,
        is_available: input.isAvailable,
        ready_now: input.readyNow,
        prep_minutes: input.prepMinutes,
        available_for_delivery: input.availableForDelivery,
        available_for_collection: input.availableForCollection,
        track_stock: input.trackStock,
        stock_count: input.trackStock ? input.stockCount : null,
        low_stock_threshold: input.trackStock ? input.lowStockThreshold : null,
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
    for (const key of ["menu_category", "is_available", "track_stock", "stock_count", "ready_now", "prep_minutes", "available_for_delivery", "available_for_collection"] as const) {
      if (input[key] !== undefined) patch[key] = input[key];
    }
    if (!canManageManualMenu(categorySlugs)) {
      patch.ready_now = true;
      patch.prep_minutes = null;
    }
    if (!Object.keys(patch).length) throw new HttpError(400, "No changes supplied.");
    const { data, error } = await admin.from("products").update(patch).eq("id", input.productId).eq("vendor_id", vendor.id).select("id,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection").single();
    if (error) throw error;
    return Response.json({ product: data });
  } catch (error) { return toResponse(error); }
}

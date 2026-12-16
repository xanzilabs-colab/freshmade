import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { optionGroupsForRpc, VendorOptionGroupsSchema } from "@/lib/vendor-menu-options";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";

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
const Create = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  menuCategory: z.string().trim().min(1).max(40).default("Other"),
  priceCents: z.number().int().min(1).max(1_000_000),
  trackStock: z.boolean().default(false),
  stockCount: z.number().int().min(0).max(10000).nullable().default(null),
  lowStockThreshold: z.number().int().min(0).max(10000).nullable().default(null),
  readyNow: z.boolean().default(false),
  prepMinutes: z.number().int().min(1).max(240).nullable().default(null),
  availableForDelivery: z.boolean().default(true),
  availableForCollection: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  optionGroups: VendorOptionGroupsSchema.default([]),
}).refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});
export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [menuResult, categorySlugs] = await Promise.all([
      admin.from("products").select("id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,low_stock_threshold,ready_now,prep_minutes,catalogue_product_id,available_for_delivery,available_for_collection,product_images(path,sort_order)").eq("vendor_id", vendor.id).is("deleted_at", null).order("sort_order"),
      vendorCategorySlugs(admin, vendor.id, vendor.category_id),
    ]);
    const { data, error } = menuResult;
    if (error) throw error;
    const products = (data ?? []).map((product) => ({
      ...product,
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
    const input = Create.parse(await request.json());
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

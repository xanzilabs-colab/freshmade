import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { optionGroupsForRpc, VendorOptionGroupsSchema } from "@/lib/vendor-menu-options";
import { catalogImageUrl } from "@/lib/catalog-images";
import { canManageLivestockMenu, canManageManualMenu } from "@/lib/vendor-menu-policy";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { localMarketOrderName } from "@/lib/local-markets";
import { localMarketProductCategories } from "@/lib/local-markets-server";
import { livestockColorError, livestockListingName, LivestockMenuSchema } from "@/lib/livestock-listings";
import { isMissingLivestockProductColumns, livestockListingSchemaInstalled, livestockProductCategories } from "@/lib/livestock-server";
import { ElectronicsMenuSchema, LocalMarketMenuSchema } from "@/lib/vendor-menu-schema";
import { ButcheryMenuSchema } from "@/lib/vendor-menu-schema";
import { resolveButcheryProductClassification, saveButcheryProductClassification } from "@/lib/butchery-menu";
import { saveElectronicsMenuItem } from "@/lib/electronics-menu-server";

const Id = z.string().uuid();
const Update = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500),
  menuCategory: z.string().trim().min(1).max(40),
  subcategoryId: z.string().uuid().optional(),
  priceCents: z.number().int().min(1).max(1_000_000),
  isAvailable: z.boolean(),
  readyNow: z.boolean(),
  prepMinutes: z.number().int().min(1).max(240).nullable(),
  availableForDelivery: z.boolean(),
  availableForCollection: z.boolean(),
  trackStock: z.boolean(),
  stockCount: z.number().int().min(0).max(10000).nullable(),
  lowStockThreshold: z.number().int().min(0).max(10000).nullable(),
  barcode: z.string().regex(/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/).nullable().optional(),
  barcodeSource: z.enum([
    "own-catalogue",
    "upcitemdb",
    "open-products-facts",
    "open-food-facts",
    "open-beauty-facts",
    "open-pet-food-facts",
  ]).nullable().optional(),
  optionGroups: VendorOptionGroupsSchema,
}).refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});
const CatalogueAvailabilityUpdate = z.object({
  isAvailable: z.boolean(),
  availableForDelivery: z.boolean(),
  availableForCollection: z.boolean(),
}).strict().refine((value) => value.availableForDelivery || value.availableForCollection, {
  message: "Choose delivery, collection, or both for this item.",
});

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const id = Id.parse((await context.params).id);
    const admin = supabaseAdmin();
    let { data, error } = await admin.from("products")
      .select("*,product_images(id,path,sort_order),product_option_groups(id,name,selection_type,is_required,max_selections,sort_order,product_options(id,name,price_delta_cents,sort_order))")
      .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).single();
    if (isMissingLivestockProductColumns(error)) {
      const fallback = await admin.from("products")
        .select("*,product_images(id,path,sort_order),product_option_groups(id,name,selection_type,is_required,max_selections,sort_order,product_options(id,name,price_delta_cents,sort_order))")
        .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).single();
      data = fallback.data;
      error = fallback.error;
    }
    if (error || !data) throw new HttpError(404, "Menu item not found.");
    const localMarketCategory = data.local_market_category_id
      ? (await localMarketProductCategories(supabaseAdmin()))
        .find((category) => category.id === data.local_market_category_id) ?? null
      : null;
    const livestockCategory = data.livestock_category_id
      ? (await livestockProductCategories(supabaseAdmin()))
        .find((category) => category.id === data.livestock_category_id) ?? null
      : null;
    const images: { id: string; path: string; sort_order: number; url: string }[] =
      (data.product_images ?? []).map((image: { id: string; path: string; sort_order: number }) => ({
      ...image,
      url: catalogImageUrl(image.path, (path) => supabaseAdmin().storage.from("product-images").getPublicUrl(path).data.publicUrl),
    })).sort((a: { sort_order: number }, b: { sort_order: number }) => a.sort_order - b.sort_order);
    const optionGroupRows: {
      id: string;
      name: string;
      selection_type: "single" | "multiple";
      is_required: boolean;
      max_selections: number | null;
      sort_order: number;
      product_options: { name: string; price_delta_cents: number; sort_order: number }[] | null;
    }[] = data.product_option_groups ?? [];
    const optionGroups = optionGroupRows.slice().sort((a, b) => a.sort_order - b.sort_order).map((group) => ({
      name: group.name,
      selectionType: group.selection_type,
      required: group.is_required,
      maxSelections: group.max_selections,
      options: (group.product_options ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map((option) => ({
        name: option.name,
        priceDeltaCents: option.price_delta_cents,
      })),
    }));
    return Response.json({
      product: {
        ...data,
        local_market_category_name: localMarketCategory?.name ?? null,
        local_market_parent_category_name: localMarketCategory?.parentCategoryName ?? null,
        livestock_category_name: livestockCategory?.name ?? null,
        livestock_category_slug: livestockCategory?.slug ?? null,
        product_images: images,
        optionGroups,
      },
    });
  } catch (error) { return toResponse(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const id = Id.parse((await context.params).id);
    const admin = supabaseAdmin();
    const body = await request.json();
    const categorySlugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
    if (categorySlugs.includes("electronics-accessories")
      && typeof body === "object" && body !== null && "groupId" in body) {
      const input = ElectronicsMenuSchema.parse(body);
      const { data: existingProduct, error: productError } = await admin.from("products")
        .select("id,catalogue_product_id,department_id").eq("id", id).eq("vendor_id", vendor.id)
        .is("deleted_at", null).maybeSingle();
      if (productError) throw productError;
      if (!existingProduct) throw new HttpError(404, "Menu item not found.");
      if (existingProduct.catalogue_product_id) {
        throw new HttpError(409, "Catalogue products are managed in the main catalogue.");
      }
      const electronicsDepartment = await admin.from("shop_catalogue_departments")
        .select("id").eq("name", "Electronics & Accessories").maybeSingle();
      if (electronicsDepartment.error) throw electronicsDepartment.error;
      if (existingProduct.department_id && existingProduct.department_id !== electronicsDepartment.data?.id) {
        throw new HttpError(409, "This menu item is not an Electronics & Accessories product.");
      }
      await saveElectronicsMenuItem(admin, vendor.id, categorySlugs, input, id);
      return Response.json({ saved: true });
    }
    const butcheryMode = categorySlugs.includes("butcheries") || categorySlugs.includes("butchery");
    if (butcheryMode && typeof body === "object" && body !== null && "departmentId" in body) {
      const input = ButcheryMenuSchema.parse(body);
      const { data: existingProduct, error: productError } = await admin.from("products")
        .select("id,catalogue_product_id").eq("id", id).eq("vendor_id", vendor.id)
        .is("deleted_at", null).maybeSingle();
      if (productError) throw productError;
      if (!existingProduct) throw new HttpError(404, "Menu item not found.");
      if (existingProduct.catalogue_product_id) {
        throw new HttpError(409, "Catalogue products are managed in the main catalogue.");
      }
      const classification = await resolveButcheryProductClassification(admin, categorySlugs, input);
      const { error } = await admin.rpc("save_vendor_menu_item", {
        p_product_id: id,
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
      if (error?.message.includes("product_not_found")) throw new HttpError(404, "Menu item not found.");
      if (error) throw error;
      await saveButcheryProductClassification(
        admin, vendor.id, id, classification, input.subcategoryId, input.sellingUnit, input.barcodeSource,
      );
      return Response.json({ saved: true });
    }
    if (categorySlugs.includes("local-markets") || vendor.department === "gardens_local_market") {
      const input = LocalMarketMenuSchema.parse(body);
      const category = (await localMarketProductCategories(admin))
        .find((item) => item.id === input.localMarketCategoryId);
      if (!category) throw new HttpError(400, "Choose an active Local Markets product category.");
      const productName = localMarketOrderName(category.name, {
        market_bundle_type: input.bundleType,
        market_bundle_value: input.bundleValue,
        market_bundle_unit: input.bundleUnit,
      });
      const { data: existingProduct, error: productError } = await admin.from("products")
        .select("id,catalogue_product_id").eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
      if (productError) throw productError;
      if (!existingProduct) throw new HttpError(404, "Menu item not found.");
      if (existingProduct.catalogue_product_id) {
        throw new HttpError(409, "Catalogue products are managed in the main catalogue.");
      }
      const { error } = await admin.rpc("save_vendor_menu_item", {
        p_product_id: id,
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
      if (error?.message.includes("product_not_found")) throw new HttpError(404, "Menu item not found.");
      if (error) throw error;
      return Response.json({ saved: true });
    }

    if (canManageLivestockMenu(categorySlugs)) {
      if (!await livestockListingSchemaInstalled(admin)) {
        throw new HttpError(503, "Live stock listings are not ready yet. Apply the livestock vendor listings migration first.");
      }
      const { data: existingProduct, error: productError } = await admin.from("products")
        .select("id,catalogue_product_id,livestock_category_id,stock_count,low_stock_threshold")
        .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
      if (productError) throw productError;
      if (!existingProduct) throw new HttpError(404, "Menu item not found.");
      const isLivestockPayload = typeof body === "object" && body !== null && "livestockCategoryId" in body;
      if (existingProduct.livestock_category_id || isLivestockPayload) {
        if (existingProduct.catalogue_product_id) {
          throw new HttpError(409, "Catalogue products cannot be converted into live stock listings.");
        }
        const input = LivestockMenuSchema.parse(body);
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
        const { error } = await admin.rpc("save_vendor_menu_item", {
          p_product_id: id,
          p_vendor_id: vendor.id,
          p_product: {
            name: productName,
            description: "",
            menu_category: "Live Stock",
            subcategory_id: null,
            price_cents: input.priceCents,
            is_available: input.isAvailable,
            ready_now: true,
            prep_minutes: null,
            available_for_delivery: input.availableForDelivery,
            available_for_collection: input.availableForCollection,
            track_stock: true,
            stock_count: existingProduct.stock_count ?? 0,
            low_stock_threshold: existingProduct.low_stock_threshold ?? 5,
            livestock_category_id: input.livestockCategoryId,
            livestock_color: input.livestockColor,
            market_bundle_type: input.bundleType,
            market_bundle_value: input.bundleValue,
            market_bundle_unit: input.bundleUnit,
          },
          p_groups: optionGroupsForRpc([]),
        });
        if (error?.message.includes("product_not_found")) throw new HttpError(404, "Menu item not found.");
        if (error) throw error;
        return Response.json({ saved: true });
      }
    }

    const { data: existingProduct, error: productError } = await admin.from("products")
      .select("catalogue_product_id,track_stock,stock_count").eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
    if (productError) throw productError;
    if (!existingProduct) throw new HttpError(404, "Menu item not found.");
    if (existingProduct.catalogue_product_id) {
      const lockedFields = [
        "name", "description", "menuCategory", "subcategoryId", "priceCents",
        "readyNow", "prepMinutes", "trackStock", "stockCount", "lowStockThreshold", "optionGroups",
      ];
      if (typeof body !== "object" || body === null || lockedFields.some((field) => field in body)) {
        throw new HttpError(409, "Product details and classifications are managed in the main catalogue. Only availability can be changed here.");
      }
      const availability = CatalogueAvailabilityUpdate.parse(body);
      const { error } = await admin.from("products").update({
        is_available: availability.isAvailable,
        available_for_delivery: availability.availableForDelivery,
        available_for_collection: availability.availableForCollection,
      }).eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null);
      if (error) throw error;
      return Response.json({ saved: true });
    }
    const input = Update.parse(body);
    const catalogueVendor = !canManageManualMenu(categorySlugs);
    if (!catalogueVendor && input.trackStock && input.stockCount === null) throw new HttpError(400, "Enter a stock count when stock tracking is on.");
    const { error } = await admin.rpc("save_vendor_menu_item", {
      p_product_id: id,
      p_vendor_id: vendor.id,
      p_product: {
        name: input.name,
        description: input.description,
        menu_category: input.menuCategory,
        subcategory_id: input.subcategoryId,
        price_cents: input.priceCents,
        is_available: input.isAvailable,
        ready_now: catalogueVendor || input.readyNow,
        prep_minutes: catalogueVendor ? null : input.prepMinutes,
        available_for_delivery: input.availableForDelivery,
        available_for_collection: input.availableForCollection,
        track_stock: catalogueVendor || input.trackStock,
        stock_count: catalogueVendor ? existingProduct.stock_count ?? 0 : input.trackStock ? input.stockCount : null,
        low_stock_threshold: catalogueVendor ? 5 : input.trackStock ? input.lowStockThreshold : null,
        ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
        ...(input.barcodeSource !== undefined ? { attributes: { barcodeSource: input.barcodeSource } } : {}),
      },
      p_groups: optionGroupsForRpc(input.optionGroups),
    });
    if (error?.message.includes("product_not_found")) throw new HttpError(404, "Menu item not found.");
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const id = Id.parse((await context.params).id);
    const { data, error } = await supabaseAdmin().from("products").update({ deleted_at: new Date().toISOString() })
      .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Menu item not found.");
    return Response.json({ deleted: true });
  } catch (error) { return toResponse(error); }
}

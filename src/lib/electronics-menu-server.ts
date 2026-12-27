import { HttpError } from "@/lib/errors";
import { ELECTRONICS_ACCESSORY_GROUPS, electronicsProductTitle, normalizeElectronicsBrand } from "@/lib/electronics-taxonomy";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ElectronicsMenuSchema } from "@/lib/vendor-menu-schema";
import { optionGroupsForRpc } from "@/lib/vendor-menu-options";
import type { z } from "zod";

type AdminClient = ReturnType<typeof supabaseAdmin>;
type ElectronicsInput = z.infer<typeof ElectronicsMenuSchema>;

export async function saveElectronicsMenuItem(
  admin: AdminClient,
  vendorId: string,
  categorySlugs: string[],
  input: ElectronicsInput,
  productId: string | null = null,
) {
  const { data: department, error: departmentError } = await admin.from("shop_catalogue_departments")
    .select("id,name").eq("name", "Electronics & Accessories").eq("is_active", true).maybeSingle();
  if (departmentError) throw departmentError;
  if (!department) throw new HttpError(503, "Electronics & Accessories categories are not ready yet.");

  const { data: category, error: categoryError } = await admin.from("shop_catalogue_categories")
    .select("id,name,slug,department_id").eq("id", input.groupId)
    .eq("department_id", department.id).eq("is_active", true).maybeSingle();
  if (categoryError) throw categoryError;
  const group = ELECTRONICS_ACCESSORY_GROUPS.find((item) => item.slug === category?.slug);
  if (!category || !group || !categorySlugs.includes(group.slug)) {
    throw new HttpError(400, "Choose an Electronics category selected for your shop.");
  }

  const { data: productType, error: productTypeError } = await admin.from("shop_catalogue_subcategories")
    .select("id,name,category_id").eq("id", input.productTypeId)
    .eq("category_id", category.id).eq("is_active", true).maybeSingle();
  if (productTypeError) throw productTypeError;
  if (!productType || !group.productTypes.some((name) => name === productType.name)) {
    throw new HttpError(400, "Choose a valid product type for this category.");
  }

  const brand = normalizeElectronicsBrand(input.brand);
  const name = electronicsProductTitle(brand, input.modelName, productType.name);
  const { data: savedProductId, error: saveError } = await admin.rpc("save_vendor_menu_item", {
    p_product_id: productId,
    p_vendor_id: vendorId,
    p_product: {
      name,
      description: input.description,
      menu_category: category.name,
      subcategory_id: productType.id,
      price_cents: input.priceCents,
      is_available: input.isAvailable,
      ready_now: true,
      prep_minutes: null,
      available_for_delivery: input.availableForDelivery,
      available_for_collection: input.availableForCollection,
      track_stock: false,
      stock_count: null,
      low_stock_threshold: null,
    },
    p_groups: optionGroupsForRpc([]),
  });
  if (saveError?.message.includes("product_not_found")) throw new HttpError(404, "Menu item not found.");
  if (saveError) throw saveError;
  const savedId = productId ?? savedProductId;
  if (!savedId) throw new HttpError(500, "The Electronics item could not be saved.");

  const attributes = {
    brand,
    modelName: input.modelName,
    productType: productType.name,
    productGroup: group.name,
    ...(input.barcodeSource ? { barcodeSource: input.barcodeSource } : {}),
  };
  const { error: classificationError } = await admin.from("products").update({
    department_id: department.id,
    category_id: category.id,
    subcategory_id: productType.id,
    barcode: input.barcode,
    attributes,
  }).eq("id", savedId).eq("vendor_id", vendorId);
  if (classificationError) throw classificationError;
  return savedId;
}

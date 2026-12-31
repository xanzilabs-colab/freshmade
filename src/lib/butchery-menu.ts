import { HttpError } from "@/lib/errors";
import { BUTCHERY_FILTERS, canListButcheryDepartment } from "@/lib/shop/taxonomy";
import type { BarcodeLookupSource } from "@/lib/barcode-lookup";
import type { ButcheryMenuSchema } from "@/lib/vendor-menu-schema";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { z } from "zod";

type ButcheryInput = z.infer<typeof ButcheryMenuSchema>;
type Admin = ReturnType<typeof supabaseAdmin>;

const filterOptions = new Map<string, readonly string[]>(
  BUTCHERY_FILTERS.map((filter) => [filter.key, filter.options]),
);

export async function resolveButcheryProductClassification(
  admin: Admin,
  categorySlugs: string[],
  input: Pick<ButcheryInput, "departmentId" | "categoryId" | "subcategoryId" | "attributes">,
) {
  const { data: department, error: departmentError } = await admin.from("shop_catalogue_departments")
    .select("id,name").eq("id", input.departmentId).eq("is_active", true).maybeSingle();
  if (departmentError) throw departmentError;
  if (!department) throw new HttpError(400, "Choose an active Butchery department.");

  if (!canListButcheryDepartment(categorySlugs, department.name)) {
    throw new HttpError(403, "Your Butchery signup categories do not allow listings in this department.");
  }

  const { data: category, error: categoryError } = await admin.from("shop_catalogue_categories")
    .select("id,name,department_id").eq("id", input.categoryId).eq("department_id", department.id)
    .eq("is_active", true).maybeSingle();
  if (categoryError) throw categoryError;
  if (!category) throw new HttpError(400, "Choose a category in the selected department.");

  if (input.subcategoryId) {
    const { data: subcategory, error: subcategoryError } = await admin.from("shop_catalogue_subcategories")
      .select("id").eq("id", input.subcategoryId).eq("category_id", category.id)
      .eq("is_active", true).maybeSingle();
    if (subcategoryError) throw subcategoryError;
    if (!subcategory) throw new HttpError(400, "Choose a type in the selected category.");
  }

  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(input.attributes)) {
    const options = filterOptions.get(key);
    if (!options || !options.includes(value)) {
      throw new HttpError(400, `Choose a valid ${key} filter value.`);
    }
    attributes[key] = value;
  }

  return { department, category, attributes };
}

export async function saveButcheryProductClassification(
  admin: Admin,
  vendorId: string,
  productId: string,
  classification: Awaited<ReturnType<typeof resolveButcheryProductClassification>>,
  subcategoryId: string | null,
  sellingUnit: "pack" | "kg",
  barcodeSource?: BarcodeLookupSource | null,
) {
  const { error } = await admin.from("products").update({
    department_id: classification.department.id,
    category_id: classification.category.id,
    subcategory_id: subcategoryId,
    attributes: {
      ...classification.attributes,
      selling_unit: sellingUnit,
      ...(barcodeSource ? { barcodeSource } : {}),
    },
  }).eq("id", productId).eq("vendor_id", vendorId).is("deleted_at", null);
  if (error) {
    const { error: cleanupError } = await admin.from("products")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", productId).eq("vendor_id", vendorId);
    if (cleanupError) console.error("Could not hide a Butchery item after its classification failed.", cleanupError);
    throw error;
  }
}

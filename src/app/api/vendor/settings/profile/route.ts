import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  businessName: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500),
  mainCategoryId: z.string().uuid(),
  categoryId: z.union([z.string().uuid(), z.literal("")]),
  email: z.string().trim().email().max(254).or(z.literal("")),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: categories, error: categoryError }, { data: privateDetails, error: privateError }] = await Promise.all([
      admin.from("categories").select("id,slug,name,parent_id,is_active").order("sort_order"),
      admin.from("vendor_private").select("id_doc_path").eq("vendor_id", vendor.id).maybeSingle(),
    ]);
    if (categoryError) throw categoryError;
    if (privateError) throw privateError;
    const category = (categories ?? []).find((item) => item.id === vendor.category_id);
    const livestockCategoryId = (categories ?? []).find((item) => item.slug === "livestock")?.id;
    const selectableCategories = (categories ?? []).filter((item) => (
      item.is_active || item.parent_id === livestockCategoryId
    ));
    return Response.json({
      profile: {
        businessName: vendor.business_name,
        description: vendor.description ?? "",
        categoryId: category?.parent_id ? category.id : "",
        mainCategoryId: category?.parent_id ?? category?.id ?? "",
        email: vendor.email ?? "",
        idDocumentOnFile: Boolean(privateDetails?.id_doc_path),
      },
      categories: selectableCategories,
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const [{ data: mainCategory, error: mainCategoryError }, { data: category, error: categoryError }] = await Promise.all([
      admin.from("categories").select("id").eq("id", input.mainCategoryId).is("parent_id", null).eq("is_active", true).maybeSingle(),
      input.categoryId
        ? admin.from("categories").select("id,parent_id").eq("id", input.categoryId).eq("is_active", true).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (mainCategoryError) throw mainCategoryError;
    if (categoryError) throw categoryError;
    if (!mainCategory) throw new HttpError(400, "Choose an active main category.");
    if (input.categoryId && (!category || category.parent_id !== input.mainCategoryId)) {
      throw new HttpError(400, "Choose a subcategory within the selected main category.");
    }
    const { error } = await admin.from("vendors").update({
      business_name: input.businessName,
      description: input.description || null,
      category_id: input.categoryId || input.mainCategoryId,
      email: input.email || null,
    }).eq("id", vendor.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

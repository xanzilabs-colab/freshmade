import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { VendorCategorySelectionSchema } from "@/lib/vendor-category-selection-schema";

const Input = VendorCategorySelectionSchema.extend({
  businessName: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500),
  email: z.string().trim().email().max(254).or(z.literal("")),
  shapId: z.string().trim().max(80).optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: categories, error: categoryError }, { data: privateDetails, error: privateError },
      { data: assignments, error: assignmentError }] = await Promise.all([
      admin.from("categories").select("id,slug,name,parent_id,is_active").order("sort_order"),
      admin.from("vendor_private").select("id_doc_path").eq("vendor_id", vendor.id).maybeSingle(),
      admin.from("vendor_category_assignments").select("category_id").eq("vendor_id", vendor.id),
    ]);
    if (categoryError) throw categoryError;
    if (privateError) throw privateError;
    if (assignmentError) throw assignmentError;
    const category = (categories ?? []).find((item) => item.id === vendor.category_id);
    const livestockCategoryId = (categories ?? []).find((item) => item.slug === "livestock")?.id;
    const selectableCategories = (categories ?? []).filter((item) => (
      item.is_active || item.parent_id === livestockCategoryId
    ));
    return Response.json({
      profile: {
        businessName: vendor.business_name,
        description: vendor.description ?? "",
        categoryIds: (assignments ?? []).map((item) => item.category_id)
          .filter((id) => (categories ?? []).find((entry) => entry.id === id)?.parent_id === (category?.parent_id ?? category?.id)),
        mainCategoryId: category?.parent_id ?? category?.id ?? "",
        email: vendor.email ?? "",
        shapId: vendor.shap_id ?? "",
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
    const [{ data: mainCategory, error: mainCategoryError }, { data: selectedCategories, error: categoryError }] = await Promise.all([
      admin.from("categories").select("id").eq("id", input.mainCategoryId).is("parent_id", null).eq("is_active", true).maybeSingle(),
      input.categoryIds.length
        ? admin.from("categories").select("id,parent_id").in("id", input.categoryIds).eq("is_active", true)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (mainCategoryError) throw mainCategoryError;
    if (categoryError) throw categoryError;
    if (!mainCategory) throw new HttpError(400, "Choose an active main category.");
    if (new Set(input.categoryIds).size !== input.categoryIds.length) {
      throw new HttpError(400, "Remove duplicate subcategories.");
    }
    if (selectedCategories?.length !== input.categoryIds.length || selectedCategories.some((category) => category.parent_id !== input.mainCategoryId)) {
      throw new HttpError(400, "Choose only active subcategories within the selected main category.");
    }
    const { data: currentCategory, error: currentCategoryError } = await admin.from("categories")
      .select("id,parent_id").eq("id", vendor.category_id).maybeSingle();
    if (currentCategoryError) throw currentCategoryError;
    const currentMainCategoryId = currentCategory?.parent_id ?? currentCategory?.id;
    if (!currentMainCategoryId || input.mainCategoryId !== currentMainCategoryId) {
      throw new HttpError(409, "Your main category cannot be changed here. Contact admin to request a change.");
    }
    const { data: currentChildren, error: childrenError } = await admin.from("categories")
      .select("id").eq("parent_id", currentMainCategoryId);
    if (childrenError) throw childrenError;
    const { error } = await admin.from("vendors").update({
      business_name: input.businessName,
      description: input.description || null,
      email: input.email || null,
      ...(input.shapId !== undefined ? { shap_id: input.shapId.trim() || null } : {}),
    }).eq("id", vendor.id);
    if (error) throw error;
    const mainAssignmentIds = [currentMainCategoryId, ...(currentChildren ?? []).map((category) => category.id)];
    const { error: deleteError } = await admin.from("vendor_category_assignments")
      .delete().eq("vendor_id", vendor.id).in("category_id", mainAssignmentIds);
    if (deleteError) throw deleteError;
    const assignments = [currentMainCategoryId, ...input.categoryIds].map((categoryId) => ({
      vendor_id: vendor.id,
      category_id: categoryId,
    }));
    const { error: assignmentError } = await admin.from("vendor_category_assignments").insert(assignments);
    if (assignmentError) throw assignmentError;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

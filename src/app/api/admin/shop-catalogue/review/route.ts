import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), reviewId: z.string().uuid(), subcategoryId: z.string().uuid().nullable().optional() }),
  z.object({ action: z.literal("reject"), reviewId: z.string().uuid() }),
  z.object({ action: z.literal("bulkReassign"), productIds: z.array(z.string().uuid()).min(1).max(500), subcategoryId: z.string().uuid() }),
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data: rows, error } = await admin.from("shop_catalogue_category_review")
      .select("id,product_kind,product_id,catalogue_product_id,current_department_id,current_category_id,proposed_subcategory_id,confidence,reason,status,created_at")
      .eq("status", "needs_review")
      .order("created_at", { ascending: false })
      .limit(1_000);
    if (error) throw error;
    const catalogueIds = [...new Set((rows ?? []).flatMap((row) => row.catalogue_product_id ? [row.catalogue_product_id] : []))];
    const { data: products, error: productError } = catalogueIds.length
      ? await admin.from("shop_catalogue_products")
        .select("id,name,brand,size_label,department_id,category_id,subcategory_id")
        .in("id", catalogueIds)
      : { data: [], error: null };
    if (productError) throw productError;
    const productById = new Map((products ?? []).map((product) => [product.id, product]));
    return Response.json({
      reviews: (rows ?? []).map((row) => ({
        ...row,
        product: row.catalogue_product_id ? productById.get(row.catalogue_product_id) ?? null : null,
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "bulkReassign") {
      const { data: subcategory, error: subcategoryError } = await admin.from("shop_catalogue_subcategories")
        .select("id,category_id").eq("id", input.subcategoryId).maybeSingle();
      if (subcategoryError) throw subcategoryError;
      if (!subcategory) throw new HttpError(404, "Subcategory not found.");
      const { error } = await admin.from("shop_catalogue_products")
        .update({ subcategory_id: subcategory.id, category_id: subcategory.category_id })
        .in("id", input.productIds);
      if (error) throw error;
      await admin.from("shop_catalogue_category_review")
        .update({ status: "approved", reviewed_by: actor.id, reviewed_at: new Date().toISOString() })
        .in("catalogue_product_id", input.productIds);
      return Response.json({ reassigned: input.productIds.length });
    }
    const { data: review, error: reviewError } = await admin.from("shop_catalogue_category_review")
      .select("id,catalogue_product_id,proposed_subcategory_id").eq("id", input.reviewId).maybeSingle();
    if (reviewError) throw reviewError;
    if (!review) throw new HttpError(404, "Review not found.");
    if (input.action === "reject") {
      const { error } = await admin.from("shop_catalogue_category_review")
        .update({ status: "rejected", reviewed_by: actor.id, reviewed_at: new Date().toISOString() }).eq("id", input.reviewId);
      if (error) throw error;
      return Response.json({ rejected: true });
    }
    const subcategoryId = input.subcategoryId ?? review.proposed_subcategory_id;
    if (!subcategoryId) throw new HttpError(400, "Choose a subcategory before approving.");
    if (!review.catalogue_product_id) throw new HttpError(400, "This review has no catalogue product.");
    const { data: subcategory, error: subcategoryError } = await admin.from("shop_catalogue_subcategories")
      .select("id,category_id").eq("id", subcategoryId).maybeSingle();
    if (subcategoryError) throw subcategoryError;
    if (!subcategory) throw new HttpError(404, "Subcategory not found.");
    const { error: productError } = await admin.from("shop_catalogue_products")
      .update({ subcategory_id: subcategory.id, category_id: subcategory.category_id })
      .eq("id", review.catalogue_product_id);
    if (productError) throw productError;
    const { error } = await admin.from("shop_catalogue_category_review")
      .update({ status: "approved", proposed_subcategory_id: subcategory.id, reviewed_by: actor.id, reviewed_at: new Date().toISOString() }).eq("id", input.reviewId);
    if (error) throw error;
    return Response.json({ approved: true });
  } catch (error) {
    return toResponse(error);
  }
}

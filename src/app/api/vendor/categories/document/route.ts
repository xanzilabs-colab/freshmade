import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateRestrictedCategoryDocument } from "@/lib/vendor-private-documents";

const Prepare = z.object({
  action: z.literal("prepare"),
  categoryId: z.string().uuid(),
  mime: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().min(1).max(8 * 1024 * 1024),
});
const Complete = z.object({
  action: z.literal("complete"),
  categoryId: z.string().uuid(),
  path: z.string().min(1).max(500),
});
const Input = z.discriminatedUnion("action", [Prepare, Complete]);
const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const [{ data: category, error: categoryError }, { data: membership, error: membershipError }] = await Promise.all([
      admin.from("categories").select("is_restricted,name").eq("id", input.categoryId).maybeSingle(),
      admin.from("vendor_category_memberships").select("status")
        .eq("vendor_id", vendor.id).eq("category_id", input.categoryId).maybeSingle(),
    ]);
    if (categoryError) throw categoryError;
    if (membershipError) throw membershipError;
    if (!category || !membership) throw new HttpError(404, "Vendor category not found.");
    if (!category.is_restricted) throw new HttpError(400, "This category does not require supporting documents.");
    if (membership.status === "removed" || membership.status === "rejected") {
      throw new HttpError(409, "This category is not available for document review.");
    }

    if (input.action === "prepare") {
      const path = `${vendor.id}/category-compliance/${input.categoryId}/${randomUUID()}.${extensions[input.mime]}`;
      const { data, error } = await admin.storage.from("vendor-private").createSignedUploadUrl(path);
      if (error) throw error;
      return Response.json({ path: data.path, token: data.token });
    }

    const expectedPrefix = `${vendor.id}/category-compliance/${input.categoryId}/`;
    if (!input.path.startsWith(expectedPrefix)) throw new HttpError(400, "That upload does not belong to this category.");
    const { data: file, error: downloadError } = await admin.storage.from("vendor-private").download(input.path);
    if (downloadError) throw downloadError;
    const buffer = Buffer.from(await file.arrayBuffer());
    const mime = file.type || "";
    validateRestrictedCategoryDocument(buffer, mime);
    const { error: saveError } = await admin.from("vendor_category_documents").upsert({
      vendor_id: vendor.id,
      category_id: input.categoryId,
      document_path: input.path,
      status: "pending_review",
      review_reason: null,
      reviewed_by: null,
      reviewed_at: null,
    }, { onConflict: "vendor_id,category_id" });
    if (saveError) throw saveError;
    const { error: membershipSaveError } = await admin.from("vendor_category_memberships").update({
      status: "pending_review", updated_at: new Date().toISOString(),
    }).eq("vendor_id", vendor.id).eq("category_id", input.categoryId);
    if (membershipSaveError) throw membershipSaveError;
    return Response.json({ saved: true, status: "pending_review" });
  } catch (error) {
    return toResponse(error);
  }
}

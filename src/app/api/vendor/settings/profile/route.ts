import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  businessName: z.string().trim().min(2).max(60),
  description: z.string().trim().max(500),
  categoryId: z.string().uuid(),
  email: z.string().trim().email().max(254).or(z.literal("")),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: categories, error: categoryError }, { data: privateDetails, error: privateError }] = await Promise.all([
      admin.from("categories").select("id,name,emoji").eq("is_active", true).order("sort_order"),
      admin.from("vendor_private").select("id_doc_path").eq("vendor_id", vendor.id).maybeSingle(),
    ]);
    if (categoryError) throw categoryError;
    if (privateError) throw privateError;
    return Response.json({
      profile: {
        businessName: vendor.business_name,
        description: vendor.description ?? "",
        categoryId: vendor.category_id,
        email: vendor.email ?? "",
        idDocumentOnFile: Boolean(privateDetails?.id_doc_path),
      },
      categories: categories ?? [],
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: category, error: categoryError } = await admin.from("categories").select("id")
      .eq("id", input.categoryId).eq("is_active", true).maybeSingle();
    if (categoryError) throw categoryError;
    if (!category) throw new HttpError(400, "Choose an active category.");
    const { error } = await admin.from("vendors").update({
      business_name: input.businessName,
      description: input.description || null,
      category_id: input.categoryId,
      email: input.email || null,
    }).eq("id", vendor.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

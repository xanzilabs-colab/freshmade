import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const { data: categories, error } = await supabaseAdmin().from("categories")
      .select("id,slug,name,parent_id").eq("is_active", true).order("sort_order");
    if (error) throw error;
    const rows = categories ?? [];
    return Response.json({
      categories: rows.filter((category) => category.parent_id === null),
      subcategories: rows.filter((category) => category.parent_id !== null),
    });
  } catch (error) {
    return toResponse(error);
  }
}

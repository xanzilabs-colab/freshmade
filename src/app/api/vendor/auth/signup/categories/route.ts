import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const { data: categories, error } = await supabaseAdmin().from("categories")
      .select("id,slug,name").is("parent_id", null).eq("is_active", true).order("sort_order");
    if (error) throw error;
    return Response.json({ categories: categories ?? [] });
  } catch (error) {
    return toResponse(error);
  }
}

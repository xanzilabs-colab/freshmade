import { supabaseAdmin } from "@/lib/supabase/admin";
import { toResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";
const cacheHeaders = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

export async function GET() {
  try {
    const admin = supabaseAdmin();
    const [{ data: placements, error: placementError }, { data: sections, error: sectionError }] = await Promise.all([
      admin.from("campaign_placements")
        .select("id,booking_tab,placement_type,anchor_section_id,anchor_position,max_advertisers,rotation_seconds,is_enabled")
        .eq("is_enabled", true),
      admin.from("homepage_sections")
        .select("id,display_order,is_enabled")
        .eq("is_enabled", true)
        .order("display_order"),
    ]);
    if (placementError) throw placementError;
    if (sectionError) throw sectionError;
    return Response.json({ placements: placements ?? [], sections: sections ?? [] }, {
      headers: cacheHeaders,
    });
  } catch (error) {
    return toResponse(error);
  }
}

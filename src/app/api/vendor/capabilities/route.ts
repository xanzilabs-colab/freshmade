import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCanManageAdCampaigns } from "@/lib/vendor-menu-access";

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const canManageAdCampaigns = await vendorCanManageAdCampaigns(
      supabaseAdmin(),
      vendor.id,
      vendor.category_id,
    );
    return Response.json({ canManageAdCampaigns }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

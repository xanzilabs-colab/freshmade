import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";

const Input = z.object({
  requestedName: z.string().trim().min(2).max(60),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const slugs = await vendorCategorySlugs(supabaseAdmin(), vendor.id, vendor.category_id);
    if (!slugs.includes("local-markets") && vendor.department !== "gardens_local_market") {
      throw new HttpError(403, "Fresh from local markets requests are for local market sellers.");
    }
    const { data, error } = await supabaseAdmin().from("local_market_requests")
      .select("id,requested_name,status,created_at")
      .eq("seller_vendor_id", vendor.id).order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ requests: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const slugs = await vendorCategorySlugs(supabaseAdmin(), vendor.id, vendor.category_id);
    if (!slugs.includes("local-markets") && vendor.department !== "gardens_local_market") {
      throw new HttpError(403, "Fresh from local markets requests are for local market sellers.");
    }
    const { requestedName } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: existing, error: existingError } = await admin.from("local_market_categories")
      .select("id").ilike("name", requestedName).eq("is_active", true).maybeSingle();
    if (existingError) throw existingError;
    if (existing) throw new HttpError(409, "That produce category is already available.");
    const { data, error } = await admin.from("local_market_requests").insert({
      seller_vendor_id: vendor.id,
      requested_name: requestedName,
    }).select("id,requested_name,status,created_at").single();
    if (error) throw error;
    return Response.json({ request: data }, { status: 201 });
  } catch (error) {
    return toResponse(error);
  }
}

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Partner = z.object({
  id: z.string().uuid().optional(),
  vendorId: z.string().uuid(),
  displayName: z.string().trim().min(1).max(120),
  agreementSigned: z.boolean(),
  enabled: z.boolean(),
});

export async function POST(request: Request) {
  try {
    await requireRole("admin");
    const input = Partner.parse(await request.json());
    if (input.enabled && !input.agreementSigned) throw new HttpError(400, "A signed partner agreement is required before enabling pickup.");
    const admin = supabaseAdmin();
    const values = {
      vendor_id: input.vendorId,
      display_name: input.displayName,
      agreement_signed_at: input.agreementSigned ? new Date().toISOString() : null,
      is_enabled: input.enabled,
    };
    const query = input.id
      ? admin.from("shop_run_partners").update(values).eq("id", input.id)
      : admin.from("shop_run_partners").insert(values);
    const { data, error } = await query.select("id,display_name,is_enabled,agreement_signed_at").single();
    if (error?.code === "23505") throw new HttpError(409, "This vendor already has a partner record.");
    if (error) throw error;
    return Response.json({ partner: data });
  } catch (error) {
    return toResponse(error);
  }
}

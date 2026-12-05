import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ isActive: z.boolean() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const id = z.string().uuid().parse((await context.params).id);
    const { isActive } = Input.parse(await request.json());
    const { data, error } = await supabaseAdmin().from("promotions").update({ is_active: isActive })
      .eq("id", id).eq("vendor_id", vendor.id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Promotion not found.");
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";

const Input = z.object({
  shapId: z.string().trim().min(3).max(80),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    return Response.json({
      onlyPayShap: onlyPayShapEnabled(),
      shapId: vendor.shap_id ?? null,
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const { error } = await supabaseAdmin().from("vendors")
      .update({ shap_id: input.shapId })
      .eq("id", vendor.id);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

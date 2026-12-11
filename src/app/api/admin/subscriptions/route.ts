import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Activation = z.object({
  merchantId: z.string().uuid(),
  plan: z.enum(["daily", "weekly"]),
  paymentMethod: z.enum(["cash", "eft"]),
  reference: z.string().trim().max(100).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Activation.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: merchant, error: merchantError } = await admin.from("vendors")
      .select("id").eq("id", input.merchantId).maybeSingle();
    if (merchantError) throw merchantError;
    if (!merchant) throw new HttpError(404, "Vendor not found.");

    const { data: periodEnd, error } = await admin.rpc("activate_merchant_subscription", {
      p_merchant: merchant.id,
      p_plan: input.plan,
      p_payment_method: input.paymentMethod,
      p_reference: input.reference ?? `manual-${randomUUID()}`,
      p_actor: user.id,
    });
    if (error) throw error;
    return Response.json({ activated: true, periodEnd });
  } catch (error) {
    return toResponse(error);
  }
}

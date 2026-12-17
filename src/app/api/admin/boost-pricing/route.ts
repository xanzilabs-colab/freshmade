import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Option = z.object({
  id: z.string().uuid().optional(),
  optionType: z.enum(["hours", "days", "bundle", "custom_per_day"]),
  label: z.string().trim().min(1).max(120),
  durationHours: z.number().int().positive().nullable().optional(),
  durationDays: z.number().int().positive().nullable().optional(),
  priceCents: z.number().int().nonnegative(),
  discountFromDays: z.number().int().positive().nullable().optional(),
  discountPercent: z.number().min(0).max(100).default(0),
  isActive: z.boolean().default(false),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data, error } = await admin.from("boost_pricing")
      .select("id,option_type,label,duration_hours,duration_days,price_cents,discount_from_days,discount_percent,is_active,updated_at")
      .order("duration_days").order("duration_hours");
    if (error) throw error;
    return Response.json({ pricing: data ?? [] });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Option.parse(await request.json());
    const admin = supabaseAdmin();
    const values = {
      option_type: input.optionType,
      label: input.label,
      duration_hours: input.durationHours ?? null,
      duration_days: input.durationDays ?? null,
      price_cents: input.priceCents,
      discount_from_days: input.discountFromDays ?? null,
      discount_percent: input.discountPercent,
      is_active: input.isActive,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    };
    const query = input.id
      ? admin.from("boost_pricing").update(values).eq("id", input.id)
      : admin.from("boost_pricing").insert(values);
    const { error } = await query;
    if (error) throw error;
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}

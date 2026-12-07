import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { requireSupportAdmin } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";

const SettingsInput = z.object({
  support_max_files: z.number().int().min(1).max(4).optional(),
  support_max_file_mb: z.number().int().min(1).max(5).optional(),
  support_max_total_mb: z.number().int().min(1).max(15).optional(),
  support_tickets_per_day: z.number().int().min(1).max(50).optional(),
  support_uploads_per_day: z.number().int().min(1).max(200).optional(),
  support_order_window_days: z.number().int().min(1).max(90).optional(),
  support_reopen_days: z.number().int().min(1).max(30).optional(),
  support_first_response_hours: z.number().int().min(1).max(168).optional(),
  support_attachment_retention_days: z.number().int().min(30).max(3650).optional(),
  support_whatsapp_e164: z.string().regex(/^\+[1-9]\d{7,14}$/).or(z.literal("")).optional(),
});
const CategoryInput = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  roles: z.array(z.enum(["customer", "vendor", "driver"])).min(1),
  kind: z.enum(["general", "order"]),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  sort_order: z.number().int().min(0).max(10000),
  is_active: z.boolean(),
});
const Input = z.object({ category: CategoryInput.optional(), settings: SettingsInput.optional() })
  .refine((value) => Boolean(value.category || value.settings), "No support settings were provided.");

export async function GET() {
  try {
    await requireSupportAdmin();
    const admin = supabaseAdmin();
    const [categoriesResult, settingsResult] = await Promise.all([
      admin.from("support_categories").select("id,slug,name,roles,kind,priority,sort_order,is_active").order("sort_order"),
      admin.from("platform_settings").select("key,value").like("key", "support_%"),
    ]);
    if (categoriesResult.error) throw categoriesResult.error;
    if (settingsResult.error) throw settingsResult.error;
    return Response.json({
      categories: categoriesResult.data ?? [],
      settings: Object.fromEntries((settingsResult.data ?? []).map(({ key, value }) => [key, value])),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await requireSupportAdmin();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.category) {
      const { id, ...patch } = input.category;
      const { error } = await admin.from("support_categories").update(patch).eq("id", id);
      if (error) throw error;
    }
    if (input.settings) {
      const rows = Object.entries(input.settings).map(([key, value]) => ({ key, value }));
      const { error } = await admin.from("platform_settings").upsert(rows, { onConflict: "key" });
      if (error) throw error;
    }
    return Response.json({ ok: true });
  } catch (error) {
    return toResponse(error);
  }
}

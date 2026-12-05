import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Hours = z.array(z.object({
  dow: z.number().int().min(0).max(6),
  open_time: z.string().regex(/^\d{2}:\d{2}$/),
  close_time: z.string().regex(/^\d{2}:\d{2}$/),
})).min(1).max(7).refine((rows) => new Set(rows.map((row) => row.dow)).size === rows.length, "Each day can appear only once.")
  .refine((rows) => rows.every((row) => row.open_time < row.close_time), "Closing time must be after opening time.");

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("vendor_hours").select("dow,open_time,close_time").eq("vendor_id", vendor.id).order("dow");
    if (error) throw error;
    return Response.json({ hours: data ?? [] });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const { hours } = z.object({ hours: Hours }).parse(await request.json());
    const { error } = await supabaseAdmin().rpc("save_vendor_hours", { p_vendor: vendor.id, p_hours: hours });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}

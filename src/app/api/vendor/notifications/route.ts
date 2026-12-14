import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Update = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export async function GET() {
  try {
    const { user, vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: notifications, error }, { count, error: countError }] = await Promise.all([
      admin.from("app_notifications").select("id,title,body,url,read_at,created_at")
        .eq("recipient_user_id", user.id).eq("recipient_role", "vendor").eq("vendor_id", vendor.id)
        .order("created_at", { ascending: false }).limit(50),
      admin.from("app_notifications").select("id", { count: "exact", head: true })
        .eq("recipient_user_id", user.id).eq("recipient_role", "vendor").eq("vendor_id", vendor.id).is("read_at", null),
    ]);
    if (error) throw error;
    if (countError) throw countError;
    return Response.json({ notifications: notifications ?? [], unreadCount: count ?? 0 });
  } catch (error) { return toResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Update.parse(await request.json());
    let query = supabaseAdmin().from("app_notifications").update({ read_at: new Date().toISOString() })
      .eq("recipient_user_id", user.id).eq("recipient_role", "vendor").eq("vendor_id", vendor.id).is("read_at", null);
    if ("id" in input) query = query.eq("id", input.id);
    const { error } = await query.select("id");
    if (error) throw error;
    return Response.json({ updated: true });
  } catch (error) { return toResponse(error); }
}

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("join"), storeCode: z.string().trim().min(3).max(20) }),
  z.object({ action: z.literal("leave") }),
]);

export async function GET() {
  try {
    const user = await requireRole("driver");
    const admin = supabaseAdmin();
    const { data: membership, error } = await admin.from("store_drivers")
      .select("status,vendor_id,created_at")
      .eq("driver_id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (!membership) return Response.json({ membership: null });
    const { data: vendor, error: vendorError } = await admin.from("vendors")
      .select("business_name,store_code").eq("id", membership.vendor_id).maybeSingle();
    if (vendorError) throw vendorError;
    return Response.json({
      membership: {
        status: membership.status,
        storeName: vendor?.business_name ?? "Store",
        storeCode: vendor?.store_code ?? null,
        createdAt: membership.created_at,
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireRole("driver");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { error } = await admin.rpc(input.action === "join" ? "join_store" : "leave_store",
      input.action === "join" ? { p_code: input.storeCode } : {});
    if (error?.message.includes("Active delivery")) throw new HttpError(409, "Leave or complete your active delivery before changing stores.");
    if (error?.message.includes("Invalid store ID")) throw new HttpError(400, "This Store ID is invalid or the store is not using own drivers.");
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

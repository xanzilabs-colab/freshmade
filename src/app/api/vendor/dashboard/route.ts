import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { z } from "zod";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("checkin"), open: z.boolean() }),
  z.object({ action: z.literal("submit") }),
]);

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ count: items, error: itemsError }, { count: hours, error: hoursError }, { data: pin, error: pinError }, { data: wallet, error: walletError }, { data: orders, error: ordersError }] = await Promise.all([
      admin.from("products").select("id,product_images!inner(id)", { count: "exact", head: true }).eq("vendor_id", vendor.id).is("deleted_at", null).eq("is_available", true),
      admin.from("vendor_hours").select("id", { count: "exact", head: true }).eq("vendor_id", vendor.id),
      admin.from("vendor_private").select("location_confirmed_at,bank_name,account_holder,account_number_enc,branch_code").eq("vendor_id", vendor.id).maybeSingle(),
      admin.rpc("vendor_wallet", { p_vendor: vendor.id }).single(),
      admin.from("orders").select("id,status,total_cents").eq("vendor_id", vendor.id).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
    ]);
    const queryError = itemsError ?? hoursError ?? pinError ?? walletError ?? ordersError;
    if (queryError) throw queryError;
    const bank = Boolean(pin?.bank_name && pin.account_holder && pin.account_number_enc && pin.branch_code);
    return Response.json({ vendor, completeness: { items: (items ?? 0) > 0, hours: (hours ?? 0) > 0, location: Boolean(pin?.location_confirmed_at), bank }, wallet, orders: orders ?? [] });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "submit") {
      const { error } = await admin.rpc("submit_vendor_for_review", { p_vendor: vendor.id, p_actor: user.id });
      if (error?.message.includes("setup_incomplete")) throw new HttpError(409, "Complete all setup steps before submitting for review.");
      if (error?.message.includes("vendor_not_draft")) throw new HttpError(409, "This shop is no longer a draft.");
      if (error) throw error;
      return Response.json({ status: "pending_review" });
    }
    if (input.open && vendor.status !== "active") throw new HttpError(409, "Your shop must be approved before you can open.");
    let update = admin.from("vendors").update({ is_checked_in: input.open, checked_in_at: input.open ? new Date().toISOString() : null }).eq("id", vendor.id);
    if (input.open) update = update.eq("status", "active");
    const { data: updated, error } = await update.select("id").maybeSingle();
    if (error) throw error;
    if (!updated) throw new HttpError(409, input.open ? "Your shop must be approved before you can open." : "Your shop status could not be updated.");
    return Response.json({ open: input.open });
  } catch (error) { return toResponse(error); }
}

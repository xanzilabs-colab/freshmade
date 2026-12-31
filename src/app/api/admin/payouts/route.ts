import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { enqueueAppNotification } from "@/lib/notify";
import { payoutNotificationContent } from "@/lib/role-notification-content";
import { onlyPayShapEnabled } from "@/lib/env";

const Action = z.object({
  payoutId: z.string().uuid(),
  status: z.enum(["pending", "approved", "completed"]),
  eftReference: z.string().trim().max(100).optional(),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data, error } = await admin.from("payout_requests")
      .select("id,user_id,user_role,amount,status,bank_name,account_holder_name,account_number,branch_code,eft_reference,created_at,approved_at,completed_at")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;
    let rows = data ?? [];
    if (onlyPayShapEnabled()) rows = rows.filter((row) => row.user_role !== "vendor");
    const userIds = [...new Set(rows.map((row) => row.user_id))];
    const [{ data: profiles, error: profileError }, { data: vendors, error: vendorError }, { data: drivers, error: driverError }] = await Promise.all([
      userIds.length
        ? admin.from("profiles").select("id,full_name").in("id", userIds)
        : Promise.resolve({ data: [], error: null }),
      rows.some((row) => row.user_role === "vendor")
        ? admin.from("vendors").select("owner_id,business_name").in("owner_id", userIds)
        : Promise.resolve({ data: [], error: null }),
      rows.some((row) => row.user_role === "driver")
        ? admin.from("driver_profiles").select("user_id,display_name").in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profileError) throw profileError;
    if (vendorError) throw vendorError;
    if (driverError) throw driverError;
    const profileNames = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name]));
    const vendorNames = new Map((vendors ?? []).map((vendor) => [vendor.owner_id, vendor.business_name]));
    const driverNames = new Map((drivers ?? []).map((driver) => [driver.user_id, driver.display_name]));
    return Response.json({
      payouts: rows.map((row) => ({
        ...row,
        recipientName: row.user_role === "vendor"
          ? vendorNames.get(row.user_id) ?? profileNames.get(row.user_id) ?? "Vendor account"
          : driverNames.get(row.user_id) ?? profileNames.get(row.user_id) ?? "Driver account",
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const now = new Date().toISOString();
    const { data: current, error: currentError } = await admin.from("payout_requests")
      .select("id,user_id,user_role,amount,status,approved_at,completed_at")
      .eq("id", input.payoutId).maybeSingle();
    if (currentError) throw currentError;
    if (!current) throw new HttpError(404, "Payout request not found.");
    if (onlyPayShapEnabled() && current.user_role === "vendor") {
      throw new HttpError(409, "Vendor payouts are disabled in PayShap-only mode.");
    }
    if (input.status === "approved" && current.status === "completed") {
      throw new HttpError(409, "A completed payout cannot be moved back to approved.");
    }
    if (input.status === "pending" && current.status !== "pending") {
      throw new HttpError(409, "Use the status correction controls carefully; completed payouts cannot be reopened.");
    }

    const update = {
      status: input.status,
      approved_at: input.status === "pending" ? null : current.approved_at ?? now,
      completed_at: input.status === "completed" ? current.completed_at ?? now : null,
      ...(input.eftReference ? { eft_reference: input.eftReference } : {}),
    };
    const { data, error } = await admin.from("payout_requests")
      .update(update).eq("id", input.payoutId).select("id,status").single();
    if (error) throw error;
    if (current.status !== input.status && (current.user_role === "vendor" || current.user_role === "driver")) {
      let vendorId: string | undefined;
      if (current.user_role === "vendor") {
        const { data: vendor, error: vendorError } = await admin.from("vendors")
          .select("id").eq("owner_id", current.user_id).maybeSingle();
        if (vendorError) throw vendorError;
        if (vendor) vendorId = vendor.id;
      }
      const content = payoutNotificationContent({
        role: current.user_role,
        status: input.status,
        amount: Number(current.amount),
      });
      if (content && (current.user_role === "driver" || vendorId)) {
        await enqueueAppNotification({
          userId: current.user_id,
          role: current.user_role,
          event: `payout_${input.status}`,
          ...content,
          ...(vendorId ? { vendorId } : {}),
          dedupeKey: `app:payout:${current.id}:${current.status}:${input.status}`,
        });
      }
    }
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: "payout_status_updated",
      target: input.payoutId,
      details: { status: input.status, eftReference: input.eftReference ?? null },
    });
    if (auditError) throw auditError;
    return Response.json({ payout: data });
  } catch (error) {
    return toResponse(error);
  }
}

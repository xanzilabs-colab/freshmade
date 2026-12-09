import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

const Action = z.object({
  payoutId: z.string().uuid(),
  payoutType: z.enum(["vendor", "driver"]).default("vendor"),
  action: z.enum(["paid", "failed", "check_paystack"]),
  reference: z.string().trim().max(100).optional(),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [vendorResult, driverResult] = await Promise.all([
      admin.from("payouts")
        .select("id,vendor_id,amount_cents,status,method,requested_at,paid_at,processed_at,reference,transfer_code,paystack_status,paystack_checked_at,processed_by,vendors(business_name,owner_id)")
        .order("requested_at", { ascending: false }).limit(500),
      admin.from("driver_payouts")
        .select("id,driver_id,amount_cents,status,method,requested_at,paid_at,processed_at,reference,transfer_code,paystack_status,paystack_checked_at,processed_by")
        .order("requested_at", { ascending: false }).limit(500),
    ]);
    if (vendorResult.error) throw vendorResult.error;
    if (driverResult.error) throw driverResult.error;

    const vendorRows = vendorResult.data ?? [];
    const driverRows = driverResult.data ?? [];
    const recipientIds = [...new Set([
      ...vendorRows.flatMap((payout) => {
        const vendor = oneRelation(payout.vendors);
        return [vendor?.owner_id, payout.processed_by].filter((id): id is string => Boolean(id));
      }),
      ...driverRows.flatMap((payout) => [payout.driver_id, payout.processed_by].filter((id): id is string => Boolean(id))),
    ])];
    const [{ data: profiles, error: profilesError }, { data: driverProfiles, error: driverProfilesError }] = await Promise.all([
      recipientIds.length
        ? admin.from("profiles").select("id,full_name").in("id", recipientIds)
        : Promise.resolve({ data: [], error: null }),
      driverRows.length
        ? admin.from("driver_profiles").select("user_id,display_name").in("user_id", driverRows.map((payout) => payout.driver_id))
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesError) throw profilesError;
    if (driverProfilesError) throw driverProfilesError;

    const profilesById = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name]));
    const driverNames = new Map((driverProfiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
    const payouts = [
      ...vendorRows.map((payout) => {
        const vendor = oneRelation(payout.vendors);
        return {
          id: payout.id,
          payoutType: "vendor" as const,
          recipientName: vendor?.business_name ?? "Vendor account",
          accountName: vendor?.owner_id ? profilesById.get(vendor.owner_id) ?? null : null,
          amount_cents: payout.amount_cents,
          status: payout.status,
          method: payout.method,
          requested_at: payout.requested_at,
          paid_at: payout.paid_at,
          processed_at: payout.processed_at,
          reference: payout.reference,
          transfer_code: payout.transfer_code,
          paystack_status: payout.paystack_status,
          paystack_checked_at: payout.paystack_checked_at,
          processedBy: payout.processed_by ? profilesById.get(payout.processed_by) ?? null : null,
        };
      }),
      ...driverRows.map((payout) => ({
        id: payout.id,
        payoutType: "driver" as const,
        recipientName: driverNames.get(payout.driver_id) ?? profilesById.get(payout.driver_id) ?? "Driver account",
        accountName: profilesById.get(payout.driver_id) ?? null,
        amount_cents: payout.amount_cents,
        status: payout.status,
        method: payout.method,
        requested_at: payout.requested_at,
        paid_at: payout.paid_at,
        processed_at: payout.processed_at,
        reference: payout.reference,
        transfer_code: payout.transfer_code,
        paystack_status: payout.paystack_status,
        paystack_checked_at: payout.paystack_checked_at,
        processedBy: payout.processed_by ? profilesById.get(payout.processed_by) ?? null : null,
      })),
    ].sort((a, b) => Date.parse(b.requested_at) - Date.parse(a.requested_at));

    return Response.json({ payouts }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();

    if (input.action === "check_paystack") {
      const { data: payout, error } = input.payoutType === "vendor"
        ? await admin.from("payouts").select("id,reference,transfer_code,method").eq("id", input.payoutId).maybeSingle()
        : await admin.from("driver_payouts").select("id,reference,transfer_code,method").eq("id", input.payoutId).maybeSingle();
      if (error) throw error;
      if (!payout) throw new HttpError(404, "Payout request not found.");
      if (payout.method !== "paystack" || !payout.reference || !payout.transfer_code) {
        throw new HttpError(409, "No Paystack transfer has been started for this payout request.");
      }
      const payments = getPayments();
      if (!payments.verifyTransfer) throw new HttpError(503, "The configured payment provider cannot verify Paystack transfers.");
      const transfer = await payments.verifyTransfer(payout.reference);
      const checkedAt = new Date().toISOString();
      const { error: updateError } = input.payoutType === "vendor"
        ? await admin.from("payouts").update({ paystack_status: transfer.status, paystack_checked_at: checkedAt }).eq("id", payout.id)
        : await admin.from("driver_payouts").update({ paystack_status: transfer.status, paystack_checked_at: checkedAt }).eq("id", payout.id);
      if (updateError) throw updateError;
      const { error: auditError } = await admin.from("admin_audit").insert({
        actor_id: user.id,
        action: `payout_${input.payoutType}_paystack_status_checked`,
        target: payout.id,
        details: { reference: transfer.reference, status: transfer.status },
      });
      if (auditError) throw auditError;
      return Response.json({ paystackStatus: transfer.status, checkedAt });
    }

    const update = {
      status: input.action,
      ...(input.reference ? { reference: input.reference } : {}),
      paid_at: input.action === "paid" ? new Date().toISOString() : null,
      processed_at: new Date().toISOString(),
      processed_by: user.id,
    };
    const { data: payout, error } = input.payoutType === "vendor"
      ? await admin.from("payouts").update(update).eq("id", input.payoutId).eq("status", "requested")
        .select("id,vendor_id,amount_cents").maybeSingle()
      : await admin.from("driver_payouts").update(update).eq("id", input.payoutId).eq("status", "requested")
        .select("id,driver_id,amount_cents").maybeSingle();
    if (error) throw error;
    if (!payout) throw new HttpError(409, "This payout is no longer waiting for a decision.");

    if (input.action === "failed") {
      const { error: ledgerError } = input.payoutType === "vendor"
        ? await admin.from("ledger_entries").update({ voided_at: new Date().toISOString() }).eq("payout_id", payout.id).eq("type", "payout")
        : await admin.from("driver_ledger_entries").update({ voided_at: new Date().toISOString() }).eq("payout_id", payout.id);
      if (ledgerError) throw ledgerError;
    }
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: `payout_${input.payoutType}_${input.action}`,
      target: payout.id,
      details: { reference: input.reference ?? null },
    });
    if (auditError) throw auditError;
    return Response.json({ payout });
  } catch (error) {
    return toResponse(error);
  }
}

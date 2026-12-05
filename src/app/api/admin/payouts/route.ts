import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.object({ payoutId: z.string().uuid(), action: z.enum(["paid", "failed"]), reference: z.string().max(100).optional() });
export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("payouts").select("id,vendor_id,amount_cents,status,requested_at,reference,vendors(business_name,whatsapp_e164)").eq("status", "requested").order("requested_at");
    if (error) throw error;
    return Response.json({ payouts: data ?? [] });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: payout, error } = await admin.from("payouts").update({
      status: input.action,
      reference: input.reference ?? null,
      paid_at: input.action === "paid" ? new Date().toISOString() : null,
      processed_by: user.id,
    }).eq("id", input.payoutId).eq("status", "requested").select("id,vendor_id,amount_cents").single();
    if (error) throw error;
    if (input.action === "failed") {
      const { error: ledgerError } = await admin.from("ledger_entries").update({ voided_at: new Date().toISOString() }).eq("payout_id", payout.id).eq("type", "payout");
      if (ledgerError) throw ledgerError;
    }
    const { error: auditError } = await admin.from("admin_audit").insert({ actor_id: user.id, action: `payout_${input.action}`, target: payout.id, details: { reference: input.reference ?? null } });
    if (auditError) throw auditError;
    return Response.json({ payout });
  } catch (error) { return toResponse(error); }
}

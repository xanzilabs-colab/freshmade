import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.object({ vendorId: z.string().uuid(), action: z.enum(["approve", "suspend", "return_to_draft"]), note: z.string().max(500).optional() });
export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("vendors").select("id,business_name,slug,status,whatsapp_e164,created_at,categories(name),vendor_private(location_confirmed_at,bank_name)").order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ vendors: data ?? [] });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const status = input.action === "approve" ? "active" : input.action === "suspend" ? "suspended" : "draft";
    const { data: vendor, error } = await supabaseAdmin().from("vendors").update({ status, is_checked_in: false }).eq("id", input.vendorId).select("id,status").single();
    if (error) throw error;
    if (input.action === "approve") {
      const { error: verifyError } = await supabaseAdmin().from("vendor_private").update({ location_verified_by: user.id }).eq("vendor_id", input.vendorId);
      if (verifyError) throw verifyError;
    }
    const { error: auditError } = await supabaseAdmin().from("admin_audit").insert({ actor_id: user.id, action: input.action, target: input.vendorId, details: { note: input.note ?? null } });
    if (auditError) throw auditError;
    return Response.json({ vendor });
  } catch (error) { return toResponse(error); }
}
